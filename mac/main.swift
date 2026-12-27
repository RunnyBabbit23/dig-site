// Dig Site: native macOS window around the bundled offline game. Built by build.sh with swiftc.
import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    // DIGSITE_SELFTEST=/path/out.png plays a few seconds, saves a picture, prints frame rate and quits.
    let selfTest = ProcessInfo.processInfo.environment["DIGSITE_SELFTEST"]
    let page = Bundle.main.url(forResource: "index", withExtension: "html")!

    func applicationDidFinishLaunching(_ note: Notification) {
        setupMenu()
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        if selfTest != nil { config.userContentController.addUserScript(WKUserScript(source: "window.digDebug = true", injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let rect = NSRect(x: 0, y: 0, width: min(1360, screen.width * 0.94), height: min(850, screen.height * 0.9))
        webView = WKWebView(frame: rect, configuration: config)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Dig Site"
        window.backgroundColor = NSColor(red: 0.13, green: 0.13, blue: 0.11, alpha: 1)
        window.contentView = webView
        window.contentMinSize = NSSize(width: 900, height: 560)
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.center()
        if selfTest == nil { window.setFrameAutosaveName("DigSite") }
        window.makeKeyAndOrderFront(nil)
        webView.loadFileURL(page, allowingReadAccessTo: page)
        NSApp.activate(ignoringOtherApps: true)
    }

    // The window only ever shows the bundled game: a dropped file or link is not opened.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let to = action.request.url
        decisionHandler(to?.isFileURL == true && to?.resolvingSymlinksInPath().path == page.resolvingSymlinksInPath().path ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        window.makeFirstResponder(webView)
        guard let out = selfTest else { return }
        // DIGSITE_JOB=road (or another job id) picks the job; DIGSITE_CAM=1 checks cab view.
        let job = (ProcessInfo.processInfo.environment["DIGSITE_JOB"] ?? "load").filter { $0.isLetter }
        let cam = max(0, min(3, Int(ProcessInfo.processInfo.environment["DIGSITE_CAM"] ?? "0") ?? 0))
        let js = """
        const J = dig.JOBS.findIndex(j => j.id === "\(job)"); dig.begin(J); if (\(cam)) dig.view.setMode(\(cam)); const push = (n, i) => { for (let k = 0; k < n; k++) dig.world.update(1/60, {left:0,right:0,lift:0,tilt:0,...i}); };
        if (dig.JOBS[J].machine === 'dozer') { push(90, {left:1,right:1}); push(38, {lift:-1}); push(1, {hold:true}); push(300, {left:1,right:1}); } else {
        for (let i = 0; i < 1300; i++) dig.world.update(1/60, {swing:0,boom:0,stick:0,bucket:0,left:0,right:0});
        for (let i = 0; i < 150; i++) dig.world.update(1/60, {swing:0,boom:-1,stick:i<70?1:-1,bucket:i>100?-1:0,left:0,right:0}); }
        await new Promise(r => setTimeout(r, 1500));
        const gl = dig.view.r.getContext(); let n = 0; const t = performance.now();
        const fps = await new Promise(r => { const f = () => { n++; performance.now() - t > 3000 ? r(n / 3) : requestAnimationFrame(f); }; requestAnimationFrame(f); });
        return `fps ${fps.toFixed(0)} ratio ${dig.view.ratio} size ${innerWidth}x${innerHeight} glError ${gl.getError()} load ${dig.world.ex.load.toFixed(2)} screen ${document.body.dataset.screen}`;
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            print(result)
            webView.takeSnapshot(with: nil) { image, _ in
                if let t = image?.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: out)) }
                exit(0)
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func setupMenu() {
        let main = NSMenu(), appItem = NSMenuItem(), viewItem = NSMenuItem()
        main.addItem(appItem); main.addItem(viewItem)
        let app = NSMenu(); appItem.submenu = app
        app.addItem(withTitle: "About Dig Site", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Dig Site", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Dig Site", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let view = NSMenu(title: "View"); viewItem.submenu = view
        let full = NSMenuItem(title: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]; view.addItem(full)
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
