import UIKit
import WebKit
import Capacitor

/// Post to Facebook without leaving My Garage.
/// Facebook's iPhone app has no link to a filled-in listing and nothing can type into another app, so the listing page
/// opens here instead. The page's own script (handed over by My Garage) fills the boxes and attaches the photos.
/// Publish is always tapped by the person, never by the app.
/// FacebookPost.open({ url, setup, title, price, description }) resolves when the screen is closed.
@objc(FacebookPostPlugin)
public class FacebookPostPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FacebookPostPlugin"
    public let jsName = "FacebookPost"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    @objc func open(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https",
              FacebookPostController.isFacebook(url), let setup = call.getString("setup") else {
            call.reject("Nothing to open.", "bad_call")
            return
        }
        let parts = [("title", "Copy title"), ("price", "Copy price"), ("description", "Copy description")]
            .compactMap { (key, label) -> (String, String)? in
                guard let value = call.getString(key), !value.isEmpty else { return nil }
                return (label, value)
            }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { call.reject("No screen.", "no_screen"); return }
            let screen = FacebookPostController(url: url, setup: setup, parts: parts) { filled in
                call.resolve(["filled": filled])
            }
            let nav = UINavigationController(rootViewController: screen)
            nav.modalPresentationStyle = .fullScreen
            host.present(nav, animated: true)
        }
    }
}

final class FacebookPostController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let url: URL
    private let setup: String
    private let parts: [(String, String)]
    private let done: ([String]) -> Void
    private var web: WKWebView!
    private var timer: Timer?
    private var filled: [String] = []
    private var watcher: NSKeyValueObservation?
    private var bounces = 0
    private var opening = false

    // This screen is for signing in and listing, not for browsing Facebook or the web (the app's age rating says so).
    private static let allowed = ["/login", "/checkpoint", "/two_step_verification", "/two_factor", "/twofactor", "/recover",
                                  "/auth_platform", "/authentication", "/cookie", "/consent", "/privacy", "/confirmemail",
                                  "/device-based", "/marketplace/create", "/marketplace/you"]

    static func isFacebook(_ url: URL?) -> Bool {
        guard let host = url?.host?.lowercased() else { return false }
        return host == "facebook.com" || host.hasSuffix(".facebook.com")
    }

    private static func isAllowed(_ url: URL) -> Bool {
        return isFacebook(url) && allowed.contains { url.path.hasPrefix($0) }
    }

    init(url: URL, setup: String, parts: [(String, String)], done: @escaping ([String]) -> Void) {
        self.url = url
        self.setup = setup
        self.parts = parts
        self.done = done
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        title = "Facebook"

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default() // stays signed in to Facebook between listings
        config.defaultWebpagePreferences.preferredContentMode = .desktop // the listing form is on the desktop page
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Done", style: .done, target: self, action: #selector(close))
        let again = UIBarButtonItem(title: "New listing", style: .plain, target: self, action: #selector(restart))
        let copy = UIBarButtonItem(title: "Copy", image: nil, primaryAction: nil, menu: UIMenu(children: parts.map { (label, value) in
            UIAction(title: label) { _ in UIPasteboard.general.string = value }
        }))
        navigationItem.rightBarButtonItems = [copy, again]

        // Facebook changes pages without a normal page load, so watch the address itself.
        watcher = web.observe(\.url, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.keepOnListing() }
        }
        openListing()
        // Facebook builds its page in stages and after sign-in, so keep looking for the empty boxes.
        timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in self?.tick() }
    }

    /// Signed out, Facebook answers the listing address with its public Marketplace page and never asks for a sign-in,
    /// so someone who isn't signed in goes to the sign-in page first, and Facebook sends them on to the form from there.
    private func openListing() {
        guard !opening else { return }
        opening = true
        web.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self = self else { return }
            self.opening = false
            let signedIn = cookies.contains { $0.name == "c_user" && $0.domain.hasSuffix("facebook.com") }
            // Still not on the form after three tries: the saved sign-in is probably stale, so sign in again.
            self.web.load(URLRequest(url: signedIn && self.bounces <= 3 ? self.url : self.signIn))
        }
    }

    private var signIn: URL {
        var page = URLComponents(string: "https://www.facebook.com/login/")!
        page.queryItems = [URLQueryItem(name: "next", value: url.absoluteString)]
        return page.url!
    }

    /// Anywhere else on Facebook (the feed after sign-in, a profile) goes straight back to the listing form.
    private func keepOnListing() {
        guard timer != nil, !opening, let now = web.url, now.scheme == "https", !FacebookPostController.isAllowed(now) else { return }
        bounces += 1
        if bounces <= 6 { openListing(); return }
        web.stopLoading()
        let alert = UIAlertController(title: "Facebook didn't open the listing form",
                                      message: "Check that Marketplace works in your Facebook account, then try again.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in self?.close() })
        if presentedViewController == nil { present(alert, animated: true) }
    }

    private func tick() {
        web.evaluateJavaScript("window.__myGarage ? JSON.stringify(window.__myGarage.run()) : ''") { [weak self] result, _ in
            guard let self = self else { return }
            guard let text = result as? String, !text.isEmpty, let data = text.data(using: .utf8),
                  let got = try? JSONDecoder().decode([String].self, from: data) else {
                if FacebookPostController.isFacebook(self.web.url) && !self.web.isLoading {
                    self.web.evaluateJavaScript(self.setup, completionHandler: nil)
                }
                return
            }
            if got.count > self.filled.count { self.filled = got; self.bounces = 0 }
            self.navigationItem.prompt = self.filled.isEmpty ? nil : "Filled: " + self.filled.joined(separator: ", ")
        }
    }

    @objc private func restart() {
        filled = []
        bounces = 0
        navigationItem.prompt = nil
        openListing()
    }

    @objc private func close() {
        timer?.invalidate()
        timer = nil
        watcher = nil
        let result = filled
        dismiss(animated: true) { [done] in done(result) }
    }

    // Keep everything on this screen: no jumping out to the Facebook app.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let target = navigationAction.request.url
        guard ["https", "http", "about", "data", "blob"].contains(target?.scheme ?? "") else { decisionHandler(.cancel); return }
        // Frames inside Facebook's page (its security checks) load as they are; the page itself stays on Facebook.
        let wholePage = navigationAction.targetFrame?.isMainFrame ?? true
        decisionHandler(!wholePage || FacebookPostController.isFacebook(target) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil && FacebookPostController.isFacebook(navigationAction.request.url) { webView.load(navigationAction.request) }
        return nil
    }
}
