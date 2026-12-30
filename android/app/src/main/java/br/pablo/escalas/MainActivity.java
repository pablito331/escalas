package br.pablo.escalas;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String APP_URL = "https://pablito331.github.io/escalas/";
    private static final String CACHE_PREF = "cache_v13_limpo";
    WebView w;

    public class Bridge {
        // Login Google fora do WebView (redirect do Firebase trava em tela branca
        // dentro do WebView): abre a pagina-ponte no navegador do aparelho.
        @JavascriptInterface
        public void openAuth(final String url) {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.addCategory(Intent.CATEGORY_BROWSABLE);
                    startActivity(i);
                } catch (Exception e) {
                    w.loadUrl(url);
                }
            });
        }
    }

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);
        w = new WebView(this);
        setContentView(w);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        w.addJavascriptInterface(new Bridge(), "AndroidEscalas");

        // Uma vez nesta versao: limpa cache HTTP velho (bundle preso da v1.0/v1.1).
        SharedPreferences prefs = getSharedPreferences("escalas", MODE_PRIVATE);
        if (!prefs.getBoolean(CACHE_PREF, false)) {
            w.clearCache(true);
            prefs.edit().putBoolean(CACHE_PREF, true).apply();
        }

        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("escalas://auth")) { handleAuthDeepLink(r.getUrl()); return true; }
                if (u.contains("pablito331.github.io/escalas")) return false;
                // Google/Firebase: navegador do aparelho, nunca dentro do WebView.
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                    i.addCategory(Intent.CATEGORY_BROWSABLE);
                    startActivity(i);
                    return true;
                } catch (Exception e) { return false; }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError err) {
                if (!r.isForMainFrame()) return;
                String html = "<html><body style='background:#0f172a;color:#e2e8f0;font-family:sans-serif;"
                    + "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center'>"
                    + "<div><h2>Escalas de Louvor</h2><p>Nao deu para carregar. Verifique a internet.</p>"
                    + "<p style='color:#94a3b8;font-size:13px'>Erro " + err.getErrorCode() + ": " + err.getDescription() + "</p>"
                    + "<p><a style='color:#fbbf24' href='" + APP_URL + "?v=13'>Tentar de novo</a></p></div></body></html>";
                v.loadDataWithBaseURL(APP_URL, html, "text/html", "utf-8", null);
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView v, boolean d, boolean u, android.os.Message m) {
                WebView child = new WebView(MainActivity.this);
                child.getSettings().setJavaScriptEnabled(true);
                child.getSettings().setDomStorageEnabled(true);
                child.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView cv, WebResourceRequest r) {
                        String url = r.getUrl().toString();
                        if (url.startsWith("escalas://auth")) { handleAuthDeepLink(r.getUrl()); return true; }
                        try {
                            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                            i.addCategory(Intent.CATEGORY_BROWSABLE);
                            startActivity(i);
                        } catch (Exception e) { w.loadUrl(url); }
                        return true;
                    }
                });
                WebView.WebViewTransport t = (WebView.WebViewTransport) m.obj;
                t.setWebView(child);
                m.sendToTarget();
                return true;
            }
        });

        if (!handleIntent(getIntent())) {
            if (b != null) w.restoreState(b);
            else w.loadUrl(APP_URL + "?v=13");
        }
    }

    private boolean handleIntent(Intent intent) {
        if (intent != null && intent.getData() != null
                && "escalas".equals(intent.getData().getScheme())) {
            handleAuthDeepLink(intent.getData());
            return true;
        }
        return false;
    }

    private void handleAuthDeepLink(Uri uri) {
        String query = uri.getEncodedQuery() == null ? "" : uri.getEncodedQuery();
        // Guarda a volta do login: se a pagina ainda estiver carregando ou o
        // usuario voltar manualmente ao app, onResume reaplica o #auth=.
        getSharedPreferences("escalas", MODE_PRIVATE).edit()
            .putString("pending_auth", query).apply();
        w.loadUrl(APP_URL + "?v=13#auth=" + query);
    }

    @Override
    protected void onResume() {
        super.onResume();
        SharedPreferences prefs = getSharedPreferences("escalas", MODE_PRIVATE);
        String pending = prefs.getString("pending_auth", null);
        if (pending != null && !pending.isEmpty() && w != null) {
            String url = w.getUrl();
            if (url == null || !url.contains("#auth=")) {
                prefs.edit().remove("pending_auth").apply();
                w.loadUrl(APP_URL + "?v=13#auth=" + pending);
            } else {
                prefs.edit().remove("pending_auth").apply();
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    public void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        w.saveState(b);
    }

    @Override
    public boolean onKeyDown(int c, KeyEvent e) {
        if (c == KeyEvent.KEYCODE_BACK && w.canGoBack()) { w.goBack(); return true; }
        return super.onKeyDown(c, e);
    }
}
