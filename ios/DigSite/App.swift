// Dig Site for iPad and iPhone: a full-screen web view around the bundled offline game.
import SwiftUI
import WebKit

@main struct DigSiteApp: App {
    var body: some Scene {
        WindowGroup {
            GameView().ignoresSafeArea().background(Color(red: 0.13, green: 0.13, blue: 0.11).ignoresSafeArea())
                .statusBarHidden().persistentSystemOverlays(.hidden)
                .defersSystemGestures(on: .all)  // the sticks sit close to the edges
        }
    }
}

struct GameView: UIViewRepresentable {
    final class Coordinator: NSObject, WKNavigationDelegate {
        // iPadOS can drop the web content while the app is in the background.
        func webViewWebContentProcessDidTerminate(_ web: WKWebView) { GameView.load(web) }
        // The view only ever shows the bundled game.
        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let to = action.request.url
            decisionHandler(to?.isFileURL == true && to?.resolvingSymlinksInPath().path == GameView.page.resolvingSymlinksInPath().path ? .allow : .cancel)
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.isOpaque = false; web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false; web.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        web.isInspectable = true
        #endif
        GameView.load(web); return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}
    static let page = Bundle.main.url(forResource: "index", withExtension: "html")!
    static func load(_ web: WKWebView) { web.loadFileURL(page, allowingReadAccessTo: page) }
}
