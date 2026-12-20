import AppKit
import WebKit

/// Transparent, borderless panel that holds the cat. It never takes focus from your apps.
final class CatPanel: NSPanel {
    static func make() -> CatPanel {
        let p = CatPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 330),
                         styleMask: [.borderless, .nonactivatingPanel],
                         backing: .buffered, defer: false)
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = false
        p.hidesOnDeactivate = false
        p.becomesKeyOnlyIfNeeded = true
        p.ignoresMouseEvents = true
        p.isReleasedWhenClosed = false
        p.animationBehavior = .none
        p.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        return p
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class CatWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) { menu.removeAllItems() }
}

/// WKUserContentController keeps a strong reference to its handler; this breaks the cycle.
@MainActor
final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}

/// Hosts the 3D engine (three.js in a WebView), feeds it the mouse, and moves the window with the cat.
@MainActor
final class CatWindowController: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    static let baseW: CGFloat = 360
    static let baseH: CGFloat = 330
    static let baseAnchor: CGFloat = 62   // where the feet are, from the bottom of the window

    let panel: CatPanel
    let web: CatWebView
    private let settings: AppSettings
    private var timer: Timer?
    private var ready = false
    private var paused = false
    private var screensKey = ""
    private var tickCount = 0
    private(set) var catPoint = CGPoint.zero

    var onStatus: ((String) -> Void)?
    var onSound: ((String) -> Void)?
    var onPurr: ((Bool) -> Void)?
    var onMenu: (() -> Void)?
    var onAte: (() -> Void)?

    var isVisible: Bool { !paused }

    init(settings: AppSettings) {
        self.settings = settings
        panel = CatPanel.make()
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        if #available(macOS 14.0, *) {
            config.preferences.inactiveSchedulingPolicy = WKPreferences.InactiveSchedulingPolicy.none
        }
        web = CatWebView(frame: NSRect(x: 0, y: 0, width: 360, height: 330), configuration: config)
        super.init()

        web.configuration.userContentController.add(WeakScriptHandler(self), name: "deskcat")
        web.setValue(false, forKey: "drawsBackground")
        web.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 DeskCat/2.0"
        web.underPageBackgroundColor = .clear
        web.navigationDelegate = self
        web.autoresizingMask = [.width, .height]
        panel.contentView = web

        catPoint = Self.savedOrDefaultPoint()
        applyWindowSettings()
        if let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") {
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            NSLog("DeskCat: web/index.html is missing from the app bundle")
        }
        panel.orderFrontRegardless()

        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    // MARK: - Window

    func applyWindowSettings() {
        let s = CGFloat(settings.size)
        panel.setContentSize(NSSize(width: Self.baseW * s, height: Self.baseH * s))
        panel.level = settings.alwaysOnTop
            ? .floating
            : NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        placeWindow()
    }

    private func placeWindow() {
        let s = CGFloat(settings.size)
        panel.setFrameOrigin(NSPoint(x: catPoint.x - Self.baseW * s / 2, y: catPoint.y - Self.baseAnchor * s))
    }

    func show() {
        paused = false
        panel.orderFrontRegardless()
    }

    func hide() {
        paused = true
        panel.orderOut(nil)
        onPurr?(false)
    }

    // MARK: - Talking to the engine

    private func js(_ code: String) {
        web.evaluateJavaScript(code, completionHandler: nil)
    }

    func pushSettings() {
        applyWindowSettings()
        guard ready else { return }
        js("DC.settings(\(settings.engineJSON)); 0")
    }

    func treat(at p: CGPoint) { if ready { js("DC.treat(\(p.x), \(p.y)); 0") } }
    func cancelTreat() { if ready { js("DC.cancelTreat(); 0") } }
    func callOver() {
        if paused { show() }
        if ready { js("DC.callOver(); 0") }
    }

    func resetPosition() {
        let vf = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        catPoint = CGPoint(x: vf.maxX - 260, y: vf.minY + 8)
        placeWindow()
        if ready { js("DC.start(\(catPoint.x), \(catPoint.y)); 0") }
    }

    func loadCustomModel(from url: URL) throws {
        let data = try Data(contentsOf: url)
        if ready { js("DC.loadModelBase64('\(data.base64EncodedString())'); 0") }
    }

    func resetModel() { if ready { js("DC.resetModel(); 0") } }

    private func sendScreens(force: Bool) {
        let list = NSScreen.screens.map { s -> [String: Double] in
            let f = s.visibleFrame
            return ["x": Double(f.minX), "y": Double(f.minY), "w": Double(f.width), "h": Double(f.height)]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: list),
              let json = String(data: data, encoding: .utf8) else { return }
        if force || json != screensKey {
            screensKey = json
            js("DC.screens(\(json)); 0")
        }
    }

    @objc private func screensChanged() { if ready { sendScreens(force: true) } }

    private func startTimer() {
        guard timer == nil else { return }
        let t = Timer(timeInterval: 1.0 / 60.0, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    @objc private func tick() {
        guard ready, !paused else { return }
        let p = NSEvent.mouseLocation
        let buttons = NSEvent.pressedMouseButtons
        js("DC.input(\(p.x), \(p.y), \(buttons))")
        tickCount += 1
        if tickCount % 60 == 0 { sendScreens(force: false) }
        if tickCount % 600 == 0 { savePosition() }
    }

    // MARK: - Messages from the engine

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["t"] as? String else { return }
        switch type {
        case "ready":
            if !ready {
                ready = true
                sendScreens(force: true)
                js("DC.start(\(catPoint.x), \(catPoint.y)); 0")
                js("DC.settings(\(settings.engineJSON)); 0")
                if settings.customModel, FileManager.default.fileExists(atPath: AppSettings.customModelURL.path) {
                    try? loadCustomModel(from: AppSettings.customModelURL)
                }
                startTimer()
            }
        case "frame":
            if let x = (m["x"] as? NSNumber)?.doubleValue, let y = (m["y"] as? NSNumber)?.doubleValue {
                catPoint = CGPoint(x: x, y: y)
                placeWindow()
            }
            let wants = (m["mouse"] as? NSNumber)?.boolValue ?? false
            if panel.ignoresMouseEvents == wants { panel.ignoresMouseEvents = !wants }
        case "status":
            onStatus?(m["text"] as? String ?? "")
        case "sound":
            onSound?(m["id"] as? String ?? "")
        case "purr":
            onPurr?((m["on"] as? NSNumber)?.boolValue ?? false)
        case "menu":
            onMenu?()
        case "ate":
            onAte?()
        case "error":
            NSLog("DeskCat engine error: %@", m["text"] as? String ?? "?")
        default:
            break
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        NSLog("DeskCat: page failed: %@", error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // The web process crashed or was killed: reload the cat.
        ready = false
        webView.reload()
    }

    // MARK: - Position memory

    func savePosition() {
        UserDefaults.standard.set(Double(catPoint.x), forKey: "catX")
        UserDefaults.standard.set(Double(catPoint.y), forKey: "catY")
    }

    private static func savedOrDefaultPoint() -> CGPoint {
        let d = UserDefaults.standard
        if let x = d.object(forKey: "catX") as? Double, let y = d.object(forKey: "catY") as? Double {
            let p = CGPoint(x: x, y: y)
            if NSScreen.screens.contains(where: { $0.frame.insetBy(dx: 20, dy: -20).contains(p) }) { return p }
        }
        let vf = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        return CGPoint(x: vf.maxX - 260, y: vf.minY + 8)
    }
}
