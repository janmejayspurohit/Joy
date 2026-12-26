import CoreLocation
import Foundation

final class Locator: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private let onlyReport = CommandLine.arguments.contains("--permissions")

  func start() {
    manager.delegate = self
    if onlyReport { return }
    manager.desiredAccuracy = kCLLocationAccuracyKilometer
    switch manager.authorizationStatus {
    case .notDetermined: manager.requestWhenInUseAuthorization()
    case .denied, .restricted: finish(["error": "denied"], code: 2)
    default: manager.startUpdatingLocation()
    }
  }

  // macOS calls this once as soon as the delegate is set.
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if onlyReport { finish(["location": status(manager.authorizationStatus)], code: 0) }
    switch manager.authorizationStatus {
    case .denied, .restricted: finish(["error": "denied"], code: 2)
    case .authorizedAlways, .authorized: manager.startUpdatingLocation()
    default: break
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let fix = locations.last else { return }
    finish(["latitude": fix.coordinate.latitude, "longitude": fix.coordinate.longitude, "accuracy": fix.horizontalAccuracy], code: 0)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if (error as? CLError)?.code == .locationUnknown { return }
    finish(["error": error.localizedDescription], code: 1)
  }

  private func status(_ authorization: CLAuthorizationStatus) -> String {
    switch authorization {
    case .notDetermined: "not-determined"
    case .denied, .restricted: "denied"
    default: "granted"
    }
  }

  func finish(_ payload: [String: Any], code: Int32) -> Never {
    if let data = try? JSONSerialization.data(withJSONObject: payload) { FileHandle.standardOutput.write(data) }
    exit(code)
  }
}

@main
struct JoyLocate {
  static func main() {
    let locator = Locator()
    locator.start()
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { locator.finish(["error": "timeout"], code: 3) }
    RunLoop.main.run()
  }
}
