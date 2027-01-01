import Foundation
import IOKit

// Prints the Mac's numbers as one JSON line per reading, and ends together with Joy.
// A number on standard input sets the seconds between readings; "memory" and "cpu" ask which app uses the most.

private struct Reading: Encodable {
  let cpu, ram, gpu, up, down: Double
  let pressure: Int32
  let heat: Int
}

private struct Biggest: Encodable {
  let most: String
  let bytes: UInt64?
}

private func print(_ line: some Encodable) {
  guard var data = try? JSONEncoder().encode(line) else { return }
  data.append(0x0A)
  FileHandle.standardOutput.write(data)
}

private let host = mach_host_self()

private func statistics<T>(_ value: T, _ read: (host_info64_t, UnsafeMutablePointer<mach_msg_type_number_t>) -> kern_return_t) -> T {
  var value = value
  let size = MemoryLayout<T>.size / MemoryLayout<integer_t>.size
  var count = mach_msg_type_number_t(size)
  _ = withUnsafeMutablePointer(to: &value) { $0.withMemoryRebound(to: integer_t.self, capacity: size) { read($0, &count) } }
  return value
}

private func processorTicks() -> (busy: UInt32, idle: UInt32) {
  let (user, system, idle, nice) = statistics(host_cpu_load_info()) { host_statistics(host, HOST_CPU_LOAD_INFO, $0, $1) }.cpu_ticks
  return (user &+ system &+ nice, idle)
}

// What Activity Monitor calls memory used: apps, wired and compressed.
private func memoryUsed() -> Double {
  let pages = statistics(vm_statistics64()) { host_statistics64(host, HOST_VM_INFO64, $0, $1) }
  let used = Int64(pages.internal_page_count) + Int64(pages.wire_count) + Int64(pages.compressor_page_count) - Int64(pages.purgeable_count)
  return Double(max(0, used)) * Double(vm_kernel_page_size)
}

private func graphicsBusy() -> Double {
  let chip = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOAccelerator"))
  guard chip != 0 else { return 0 }
  defer { IOObjectRelease(chip) }
  let report = IORegistryEntryCreateCFProperty(chip, "PerformanceStatistics" as CFString, nil, 0)?.takeRetainedValue() as? [String: Any]
  return report?["Device Utilization %"] as? Double ?? 0
}

// Ethernet and Wi-Fi only, so traffic through a VPN counts once.
private func networkBytes() -> (received: UInt64, sent: UInt64) {
  var request = [CTL_NET, PF_ROUTE, 0, 0, NET_RT_IFLIST2, 0]
  var size = 0
  guard sysctl(&request, 6, nil, &size, nil, 0) == 0 else { return (0, 0) }
  var list = [UInt8](repeating: 0, count: size)
  guard sysctl(&request, 6, &list, &size, nil, 0) == 0 else { return (0, 0) }
  var total = (received: UInt64(0), sent: UInt64(0))
  list.withUnsafeBytes { bytes in
    var at = 0
    while at + MemoryLayout<if_msghdr>.size <= size {
      let header = bytes.loadUnaligned(fromByteOffset: at, as: if_msghdr.self)
      if Int32(header.ifm_type) == RTM_IFINFO2 {
        var name = [CChar](repeating: 0, count: Int(IF_NAMESIZE))
        if if_indextoname(UInt32(header.ifm_index), &name) != nil, name[0] == 101, name[1] == 110 {
          let traffic = bytes.loadUnaligned(fromByteOffset: at, as: if_msghdr2.self).ifm_data
          total.received += traffic.ifi_ibytes
          total.sent += traffic.ifi_obytes
        }
      }
      at += max(1, Int(header.ifm_msglen))
    }
  }
  return total
}

private func memoryPressure() -> Int32 {
  var level: Int32 = 1
  var size = MemoryLayout<Int32>.size
  sysctlbyname("kern.memorystatus_vm_pressure_level", &level, &size, nil, 0)
  return level
}

private func appName(_ path: String) -> String {
  let parts = path.split(separator: "/")
  if let bundle = parts.first(where: { $0.hasSuffix(".app") }) { return String(bundle.dropLast(4)) }
  // Some tools are stored under their version, like claude/versions/2.1.3.
  return String(parts.last { $0 != "versions" && $0.first?.isNumber != true } ?? "")
}

private func perProcess(_ value: (rusage_info_v2) -> UInt64) -> [pid_t: UInt64] {
  var pids = [pid_t](repeating: 0, count: Int(proc_listallpids(nil, 0)) + 64)
  let count = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
  return pids.prefix(Int(max(0, count))).reduce(into: [:]) { result, pid in
    var usage = rusage_info_v2()
    let status = withUnsafeMutablePointer(to: &usage) {
      $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V2, $0) }
    }
    if status == 0 { result[pid] = value(usage) }
  }
}

private func biggest(_ processes: [pid_t: UInt64]) -> (key: String, value: UInt64)? {
  processes.reduce(into: [String: UInt64]()) { apps, process in
    var path = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
    if proc_pidpath(process.key, &path, UInt32(path.count)) > 0 { apps[appName(String(cString: path)), default: 0] += process.value }
  }.max { $0.value < $1.value }
}

private func busyTime() -> [pid_t: UInt64] { perProcess { $0.ri_user_time + $0.ri_system_time } }

@main
struct JoyStats {
  static func main() {
    let memory = Double(ProcessInfo.processInfo.physicalMemory)
    let timer = DispatchSource.makeTimerSource(queue: .main)
    var last = (ticks: processorTicks(), network: networkBytes(), at: DispatchTime.now().uptimeNanoseconds)

    timer.setEventHandler {
      let now = (ticks: processorTicks(), network: networkBytes(), at: DispatchTime.now().uptimeNanoseconds)
      let busy = Double(now.ticks.busy &- last.ticks.busy), idle = Double(now.ticks.idle &- last.ticks.idle)
      let seconds = max(0.001, Double(now.at - last.at) / 1e9)
      // A network card that was unplugged takes its count with it.
      func rate(_ next: UInt64, _ before: UInt64) -> Double { next > before ? Double(next - before) / seconds : 0 }
      print(Reading(
        cpu: 100 * busy / max(1, busy + idle), ram: 100 * memoryUsed() / memory, gpu: graphicsBusy(),
        up: rate(now.network.sent, last.network.sent), down: rate(now.network.received, last.network.received),
        pressure: memoryPressure(), heat: ProcessInfo.processInfo.thermalState.rawValue))
      last = now
    }
    timer.schedule(deadline: .now() + 1, repeating: 5, leeway: .milliseconds(500))
    timer.activate()

    func obey(_ command: String) {
      if command == "memory", let app = biggest(perProcess(\.ri_phys_footprint)) {
        print(Biggest(most: app.key, bytes: app.value))
      } else if command == "cpu" {
        let before = busyTime()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
          let used = busyTime().reduce(into: [pid_t: UInt64]()) { $0[$1.key] = $1.value - min($1.value, before[$1.key] ?? $1.value) }
          if let app = biggest(used) { print(Biggest(most: app.key, bytes: nil)) }
        }
      } else if let seconds = Double(command) {
        timer.schedule(deadline: .now() + min(1, seconds), repeating: seconds, leeway: .milliseconds(Int(seconds * 100)))
      }
    }
    Thread.detachNewThread {
      while let command = readLine() { DispatchQueue.main.async { obey(command) } }
      exit(0)
    }
    dispatchMain()
  }
}
