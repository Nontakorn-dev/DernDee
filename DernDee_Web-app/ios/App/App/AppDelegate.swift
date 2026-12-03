import UIKit
import AVFoundation
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    private func configureWebViewEdgeToEdge() {
        let clinicalBg = UIColor(red: 244.0 / 255.0, green: 248.0 / 255.0, blue: 251.0 / 255.0, alpha: 1.0)
        window?.backgroundColor = clinicalBg
        guard let vc = window?.rootViewController as? CAPBridgeViewController else { return }
        vc.view.backgroundColor = clinicalBg
        if let webView = vc.webView {
            webView.isOpaque = true
            webView.backgroundColor = clinicalBg
            webView.scrollView.backgroundColor = clinicalBg
            webView.scrollView.bounces = false
            webView.scrollView.alwaysBounceVertical = false
            webView.scrollView.alwaysBounceHorizontal = false
            webView.scrollView.contentInsetAdjustmentBehavior = .never
        }
    }

    private func notifyWebViewAppState(isActive: Bool) {
        guard let vc = window?.rootViewController as? CAPBridgeViewController,
              let webView = vc.webView else { return }
        let js = "window.dispatchEvent(new CustomEvent('stepd:app-state',{detail:{isActive:\(isActive ? "true" : "false")}}));"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Ensure Thai voice coaching MP3s and game SFX still play cleanly on iPhone/iPad
        // even when the hardware silent switch is toggled on.
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .spokenAudio, options: [.mixWithOthers])
            try session.setActive(true)
        } catch {
            // Non-fatal: WKWebView will still manage audio playback.
        }
        DispatchQueue.main.async { [weak self] in
            self?.configureWebViewEdgeToEdge()
        }
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        notifyWebViewAppState(isActive: false)
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        notifyWebViewAppState(isActive: false)
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        configureWebViewEdgeToEdge()
        notifyWebViewAppState(isActive: true)
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
