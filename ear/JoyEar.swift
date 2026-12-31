import AVFoundation
import Accelerate
import CoreAudio
import CoreGraphics
import Foundation
import IOKit.hid
import os
import Speech

struct Line: Encodable {
  let type: String
  let text: String
  let final: Bool
  let t: Int64
}

let encoder = JSONEncoder()

func emit(_ type: String, _ text: String, final: Bool = false) {
  let line = Line(type: type, text: text, final: final, t: Int64(Date().timeIntervalSince1970 * 1000))
  if let data = try? encoder.encode(line), let s = String(data: data, encoding: .utf8) {
    FileHandle.standardOutput.write((s + "\n").data(using: .utf8)!)
  }
}

final class Feeder: @unchecked Sendable {
  let continuation: AsyncStream<AnalyzerInput>.Continuation
  let converter: AVAudioConverter?
  let format: AVAudioFormat

  init(continuation: AsyncStream<AnalyzerInput>.Continuation, from: AVAudioFormat, to: AVAudioFormat) {
    self.continuation = continuation
    self.format = to
    self.converter = from == to ? nil : AVAudioConverter(from: from, to: to)
  }

  func feed(_ buffer: AVAudioPCMBuffer) {
    guard let converter else {
      continuation.yield(AnalyzerInput(buffer: buffer))
      return
    }
    let ratio = format.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1024
    guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return }
    var consumed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if consumed {
        status.pointee = .noDataNow
        return nil
      }
      consumed = true
      status.pointee = .haveData
      return buffer
    }
    if error == nil && out.frameLength > 0 { continuation.yield(AnalyzerInput(buffer: out)) }
  }
}

private struct WaveformLine: Encodable {
  let type = "waveform"
  let levels: [Float]
}

private let spectrumSize = 1024

private func bandDecibels(_ samples: [Float], rate: Float, dft: vDSP_DFT_Setup) -> [Float] {
  let windowed = samples.enumerated().map { index, value in
    value * (0.5 - 0.5 * cos(2 * Float.pi * Float(index) / Float(spectrumSize)))
  }
  let silence = [Float](repeating: 0, count: spectrumSize)
  var real = silence
  var imaginary = silence
  vDSP_DFT_Execute(dft, windowed, silence, &real, &imaginary)
  let width = rate / Float(spectrumSize)
  return (0..<12).map { band -> Float in
    let first = min(spectrumSize / 2 - 1, Int(100 * pow(80, Float(band) / 12) / width))
    let last = max(first + 1, min(spectrumSize / 2, Int(100 * pow(80, Float(band + 1) / 12) / width)))
    let power = (first..<last).reduce(Float(0)) { $0 + real[$1] * real[$1] + imaginary[$1] * imaginary[$1] }
    // Speech loses energy toward high frequencies, so lift the upper bands.
    return 20 * log10(max(1e-6, sqrt(power) / Float(spectrumSize / 4))) + Float(band) * 1.5
  }
}

// Sets the top of the bars to how loud the speaker is, near the microphone or far from it.
struct VoiceRange {
  private static let quietest: Float = -45
  private static let fallPerSecond: Float = 8
  private var loudest: Float = -40

  mutating func levels(_ decibels: [Float], seconds: Float) -> [Float] {
    loudest = max(decibels.max() ?? Self.quietest, loudest - Self.fallPerSecond * seconds, Self.quietest)
    return decibels.map { max(0, min(1, ($0 - loudest + 28) / 26)) }
  }
}

// A tap gets sound only every tenth of a second. A sink gets it as the microphone delivers it.
private final class MicWaveform: @unchecked Sendable {
  private let writer = DispatchQueue(label: "joy-ear.waveform")
  private let dft = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(spectrumSize), .FORWARD)
  private let arrived: DispatchSourceUserDataAdd
  private let recent = UnsafeMutablePointer<Float>.allocate(capacity: spectrumSize)
  private let rate: Float
  private var position = 0
  private var unseen: UInt = 0
  private var range = VoiceRange()

  private(set) lazy var sink = AVAudioSinkNode { [self] _, frames, sound in
    guard let samples = sound.pointee.mBuffers.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
    let stride = Int(sound.pointee.mBuffers.mNumberChannels)
    for frame in 0..<Int(frames) {
      recent[position] = samples[frame * stride]
      position = (position + 1) % spectrumSize
    }
    arrived.add(data: UInt(frames))
    return noErr
  }

  init(rate: Float) {
    self.rate = rate
    recent.initialize(repeating: 0, count: spectrumSize)
    arrived = DispatchSource.makeUserDataAddSource(queue: writer)
    arrived.setEventHandler { [unowned self] in show(newFrames: arrived.data) }
    arrived.activate()
  }

  private func show(newFrames: UInt) {
    unseen += newFrames
    guard let dft, Float(unseen) >= rate / 50 else { return }
    let latest = (0..<spectrumSize).map { recent[(position + $0) % spectrumSize] }
    let levels = range.levels(bandDecibels(latest, rate: rate, dft: dft), seconds: Float(unseen) / rate)
    unseen = 0
    guard var data = try? JSONEncoder().encode(WaveformLine(levels: levels)) else { return }
    data.append(0x0A)
    FileHandle.standardOutput.write(data)
  }
}

private final class SpaceMonitor: @unchecked Sendable {
  let interval: UInt64
  var firstTap: UInt64?
  var tap: CFMachPort?

  init(milliseconds: UInt64) {
    interval = milliseconds * 1_000_000
  }

  func receive(_ type: CGEventType, _ event: CGEvent) {
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      firstTap = nil
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
      return
    }
    let modifiers: CGEventFlags = [.maskShift, .maskControl, .maskAlternate, .maskCommand, .maskSecondaryFn]
    guard type == .keyDown, event.getIntegerValueField(.keyboardEventKeycode) == 49,
          event.getIntegerValueField(.keyboardEventAutorepeat) == 0, event.flags.intersection(modifiers).isEmpty else {
      firstTap = nil
      return
    }
    let now = event.timestamp
    if let firstTap, now >= firstTap, now - firstTap <= interval {
      self.firstTap = nil
      shortcutLine("double-space")
    } else {
      firstTap = now
      shortcutLine("space")
    }
  }
}

private func shortcutLine(_ message: String) {
  FileHandle.standardOutput.write(Data((message + "\n").utf8))
}

private func watchSpace(milliseconds: UInt64) {
  let monitor = SpaceMonitor(milliseconds: milliseconds)
  let input = FileHandle.standardInput.fileDescriptor
  let parent = DispatchSource.makeReadSource(fileDescriptor: input, queue: .global())
  parent.setEventHandler {
    var byte: UInt8 = 0
    let count = read(input, &byte, 1)
    if count == 0 { exit(0) }
    if count > 0 { DispatchQueue.main.async { monitor.firstTap = nil } }
  }
  parent.resume()
  defer { parent.cancel() }

  if !CGPreflightListenEventAccess() && !CGRequestListenEventAccess() {
    shortcutLine("permission")
    return
  }
  let mask = (CGEventMask(1) << CGEventType.keyDown.rawValue) | (CGEventMask(1) << CGEventType.flagsChanged.rawValue)
  guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly, eventsOfInterest: mask,
    callback: { _, type, event, context in
      if let context { Unmanaged<SpaceMonitor>.fromOpaque(context).takeUnretainedValue().receive(type, event) }
      return Unmanaged.passUnretained(event)
    },
    userInfo: Unmanaged.passUnretained(monitor).toOpaque()
  ), let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0) else {
    shortcutLine("unavailable")
    return
  }
  monitor.tap = tap
  CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
  CGEvent.tapEnable(tap: tap, enable: true)
  shortcutLine("ready")
  withExtendedLifetime(monitor) { CFRunLoopRun() }
}

private struct Microphones: Encodable {
  struct Device: Encodable {
    let id: String
    let name: String
  }
  let defaultName: String?
  let devices: [Device]

  static func connected() -> Microphones {
    let session = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone], mediaType: .audio, position: .unspecified)
    return Microphones(
      defaultName: AVCaptureDevice.default(for: .audio)?.localizedName,
      devices: session.devices.map { Device(id: $0.uniqueID, name: $0.localizedName) }
    )
  }
}

private func connectedDevice(_ uid: String) -> AudioDeviceID? {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyTranslateUIDToDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var device = AudioDeviceID(kAudioObjectUnknown)
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  let status = withUnsafePointer(to: uid as CFString) {
    AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, UInt32(MemoryLayout<CFString>.size), $0, &size, &device)
  }
  return status == noErr && device != kAudioObjectUnknown ? device : nil
}

private func automationAccess(asking: Bool) -> OSStatus {
  let events = NSAppleEventDescriptor(bundleIdentifier: "com.apple.systemevents")
  return AEDeterminePermissionToAutomateTarget(events.aeDesc!, typeWildCard, typeWildCard, asking)
}

// macOS can only answer for an app that is running, and System Events quits when idle.
private func openSystemEvents() throws {
  try Process.run(URL(fileURLWithPath: "/usr/bin/open"), arguments: ["-gjb", "com.apple.systemevents"]).waitUntilExit()
}

private func automationStatus() -> String {
  switch automationAccess(asking: false) {
  case noErr: "granted"
  case OSStatus(errAEEventNotPermitted): "denied"
  case OSStatus(errAEEventWouldRequireUserConsent): "not-determined"
  default: "unknown"
  }
}

private func inputMonitoringStatus() -> String {
  switch IOHIDCheckAccess(kIOHIDRequestTypeListenEvent) {
  case kIOHIDAccessTypeGranted: "granted"
  case kIOHIDAccessTypeDenied: "denied"
  default: "not-determined"
  }
}

@main
struct JoyEar {
  static func main() async throws {
    let args = CommandLine.arguments
    if args.count == 2, args[1] == "--permissions" {
      try openSystemEvents()
      let statuses = ["automation": automationStatus(), "inputMonitoring": inputMonitoringStatus()]
      FileHandle.standardOutput.write(try encoder.encode(statuses))
      return
    }
    if args.count == 2, args[1] == "--microphones" {
      FileHandle.standardOutput.write(try encoder.encode(Microphones.connected()))
      return
    }
    if args.count == 3, args[1] == "--request" {
      if args[2] == "inputMonitoring" { _ = CGRequestListenEventAccess() }
      if args[2] == "automation" {
        try openSystemEvents()
        _ = automationAccess(asking: true)
      }
      return
    }
    if args.count == 3, args[1] == "--watch-space",
       let milliseconds = UInt64(args[2]), (100...1000).contains(milliseconds) {
      watchSpace(milliseconds: milliseconds)
      return
    }
    // Joy asks for a stop with SIGTERM once this has said it is listening; before that it simply ends the process.
    signal(SIGTERM, SIG_IGN)
    let (stops, stop) = AsyncStream<Void>.makeStream()
    let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
    term.setEventHandler { stop.yield() }
    term.resume()
    let filePath = args.firstIndex(of: "--file").map { args[$0 + 1] }
    let locale = Locale(identifier: args.firstIndex(of: "--locale").map { args[$0 + 1] } ?? "en-US")
    let engine = AVAudioEngine()
    if filePath == nil {
      // A chosen microphone that is not connected leaves the system default in place.
      if let chosen = args.firstIndex(of: "--microphone"), let device = connectedDevice(args[chosen + 1]) {
        do {
          try engine.inputNode.auAudioUnit.setDeviceID(device)
        } catch {
          emit("error", "Joy could not use the chosen microphone: \(error.localizedDescription)")
          exit(1)
        }
      }
      // Listening on a missing microphone raises an Objective-C exception, which Swift cannot catch.
      guard engine.inputNode.inputFormat(forBus: 0).sampleRate > 0 else {
        emit("error", "No microphone is connected.")
        exit(1)
      }
      guard await AVCaptureDevice.requestAccess(for: .audio) else {
        emit("error", "Joy is not allowed to use the microphone. Open Settings > Permissions to fix it.")
        exit(1)
      }
    }
    do {
      let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
      if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        emit("status", "downloading speech model")
        try await request.downloadAndInstall()
      }
      let analyzer = SpeechAnalyzer(modules: [transcriber])
      guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
        emit("error", "no supported audio format")
        exit(2)
      }
      let (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream()
      let results = Task {
        for try await r in transcriber.results {
          emit("text", String(r.text.characters), final: r.isFinal)
        }
      }
      try await analyzer.start(inputSequence: stream)
      if let filePath {
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: filePath))
        let feeder = Feeder(continuation: continuation, from: file.processingFormat, to: format)
        while file.framePosition < file.length {
          guard let buf = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 4096) else { break }
          try file.read(into: buf)
          feeder.feed(buf)
        }
        continuation.finish()
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        _ = try? await results.value
        emit("status", "done")
        exit(0)
      }
      let input = engine.inputNode
      let inFormat = input.inputFormat(forBus: 0)
      let feeder = Feeder(continuation: continuation, from: inFormat, to: format)
      let waveform = MicWaveform(rate: Float(inFormat.sampleRate))
      engine.attach(waveform.sink)
      engine.connect(input, to: waveform.sink, format: inFormat)
      input.installTap(onBus: 0, bufferSize: 2048, format: inFormat) { buffer, _ in
        feeder.feed(buffer)
      }
      engine.prepare()
      try engine.start()
      emit("status", "listening")
      Task {
        do {
          _ = try await results.value
        } catch {
          emit("error", "\(error)")
          exit(1)
        }
      }
      for await _ in stops { break }
      engine.stop()
      input.removeTap(onBus: 0)
      continuation.finish()
      try await analyzer.finalizeAndFinishThroughEndOfInput()
      _ = try await results.value
      // Exiting from here, on one path, means "stopped" is always written before the process ends.
      term.cancel()
      emit("status", "stopped")
      exit(0)
    } catch {
      emit("error", "\(error)")
      exit(1)
    }
  }
}
