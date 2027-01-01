import Foundation

// Ends the programs that were started inside Joy and outlive it. macOS counts them as part of Joy and keeps its dot
// in the Dock until the last one is gone. Called with the process ids of Joy and its terminal daemon.

private func read<T>(_ pid: pid_t, _ flavor: Int32, into value: T) -> T? {
  var value = value
  let size = Int32(MemoryLayout<T>.size)
  return proc_pidinfo(pid, flavor, 0, &value, size) == size ? value : nil
}

// The group macOS puts an app and everything started from it in. Programs cannot leave it.
private func coalition(of pid: pid_t) -> UInt64? {
  let pidCoalitionInfo: Int32 = 20 // PROC_PIDCOALITIONINFO, which the public headers leave out
  return read(pid, pidCoalitionInfo, into: (UInt64(0), UInt64(0), UInt64(0), UInt64(0), UInt64(0)))?.0
}

private func startTime(of pid: pid_t) -> Double {
  read(pid, PROC_PIDTBSDINFO, into: proc_bsdinfo()).map { Double($0.pbi_start_tvsec) + Double($0.pbi_start_tvusec) / 1e6 } ?? .infinity
}

private func programs(in coalitions: Set<UInt64>) -> [pid_t] {
  var pids = [pid_t](repeating: 0, count: Int(proc_listallpids(nil, 0)) + 64)
  let count = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
  return pids.prefix(Int(max(count, 0))).filter { pid in pid != getpid() && coalition(of: pid).map(coalitions.contains) == true }
}

private func waitForExit(of pids: [pid_t], until deadline: Date) {
  let queue = kqueue()
  defer { close(queue) }
  var left = pids.filter { pid in
    var exit = kevent(ident: UInt(pid), filter: Int16(EVFILT_PROC), flags: UInt16(EV_ADD), fflags: NOTE_EXIT, data: 0, udata: nil)
    return kevent(queue, &exit, 1, nil, 0, nil) == 0
  }.count
  while left > 0 {
    let seconds = deadline.timeIntervalSinceNow
    guard seconds > 0 else { return }
    var timeout = timespec(tv_sec: Int(seconds), tv_nsec: Int(seconds.truncatingRemainder(dividingBy: 1) * 1e9))
    var exited = kevent()
    guard kevent(queue, nil, 0, &exited, 1, &timeout) > 0 else { return }
    left -= 1
  }
}

@main
struct JoyEnd {
  static func main() {
    let joy = CommandLine.arguments.dropFirst().compactMap { pid_t($0) }
    // A Joy started from another terminal shares that app's group, and something older than Joy is in it.
    let own = Set(joy.compactMap(coalition)).filter { group in
      programs(in: [group]).min { startTime(of: $0) < startTime(of: $1) }.map(joy.contains) == true
    }
    FileHandle.standardOutput.write(Data("ready\n".utf8))
    // Joy tells its terminals to close once this is ready, so at first there is only the wait for them.
    for (signal, seconds) in [(nil, 2.0), (SIGTERM, 1.0), (SIGKILL, 1.0)] {
      let deadline = Date(timeIntervalSinceNow: seconds)
      if let signal { programs(in: own).forEach { kill($0, signal) } }
      repeat {
        let left = programs(in: own)
        if left.isEmpty { return }
        waitForExit(of: left, until: deadline)
      } while deadline.timeIntervalSinceNow > 0
    }
  }
}
