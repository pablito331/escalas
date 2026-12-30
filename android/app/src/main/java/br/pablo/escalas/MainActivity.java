package br.pablo.escalas;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String APP_URL = "https://pablito331.github.io/escalas/";
    private static final String CACHE_PREF = "cache_v143_limpo";
    // Web Client ID (OAuth) do projeto Firebase escalalouvor-4161c.
    // Preencher apos registrar o app Android (br.pablo.escalas + SHA-1 da chave)
    // no console: Authentication > Google > Web SDK configuration.
    static final String WEB_CLIENT_ID = "381055501836-3cfvcp904esojq9f54su85af2qsfjf9b.apps.googleusercontent.com";
    private boolean signInInFlight = false;
    WebView w;

    public class Bridge {
        // Login Google NATIVO (Credential Manager): seletor de conta do Android,
        // sem navegador, sem deep link, sem loop. Devolve o ID token para a
        // pagina concluir com signInWithCredential no Firebase.
        @JavascriptInterface
        public void nativeGoogleSignIn() { startNativeGoogleSignIn(); }
        @JavascriptInterface
        public boolean hasNativeGoogleSignIn() { return true; }
        // Tema da pagina -> barra de status/navegacao do Android acompanham.
        @JavascriptInterface
        public void setTheme(final boolean dark) { runOnUiThread(() -> applyBarTheme(dark)); }
    }

    private void jsAuthResult(String idToken, String error) {
        runOnUiThread(() -> {
            signInInFlight = false;
            try {
                JSONObject o = new JSONObject();
                if (idToken != null) o.put("idToken", idToken);
                if (error != null) o.put("error", error);
                w.evaluateJavascript("window.__escalasNativeAuth && window.__escalasNativeAuth(" + o.toString() + ")", null);
            } catch (Exception ignored) {}
        });
    }

    private void startNativeGoogleSignIn() {
        runOnUiThread(() -> {
            if (signInInFlight) return; // guarda anti-loop/anti-duplo toque
            if (WEB_CLIENT_ID.isEmpty()) {
                jsAuthResult(null, "Falta registrar o app Android no Firebase (Web Client ID vazio).");
                return;
            }
            signInInFlight = true;
            try {
                GetGoogleIdOption option = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setAutoSelectEnabled(false)
                    .setServerClientId(WEB_CLIENT_ID)
                    .build();
                GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(option).build();
                CredentialManager.create(this).getCredentialAsync(this, request, null,
                    Runnable::run,
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override public void onResult(GetCredentialResponse response) {
                            try {
                                if (response.getCredential() instanceof CustomCredential
                                    && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                                        .equals(response.getCredential().getType())) {
                                    GoogleIdTokenCredential cred = GoogleIdTokenCredential
                                        .createFrom(response.getCredential().getData());
                                    jsAuthResult(cred.getIdToken(), null);
                                } else {
                                    jsAuthResult(null, "Credencial inesperada: " + response.getCredential().getType());
                                }
                            } catch (Throwable e) { jsAuthResult(null, "Login nativo indisponivel: " + e); }
                        }
                        @Override public void onError(GetCredentialException e) {
                            jsAuthResult(null, e.getType() + ": " + e.getMessage());
                        }
                    });
            } catch (Throwable e) { jsAuthResult(null, "Login nativo indisponivel: " + e); }
        });
    }

    void applyBarTheme(boolean dark) {
        Window win = getWindow();
        int bar = Color.parseColor(dark ? "#0f172a" : "#1e293b");
        win.setStatusBarColor(bar);
        win.setNavigationBarColor(bar);
        int flags = win.getDecorView().getSystemUiVisibility();
        // Icones claros nas duas barras (fundo escuro nos dois temas).
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        win.getDecorView().setSystemUiVisibility(flags);
        if (w != null) w.setBackgroundColor(Color.parseColor(dark ? "#0f172a" : "#F8F7F3"));
    }

    @Override
    public void onCreate(Bundle b) {
        boolean night = (getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        super.onCreate(b);
        w = new WebView(this);
        applyBarTheme(night);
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
                if (u.contains("pablito331.github.io/escalas")) return false;
                // Links externos abrem no navegador; login Google e nativo.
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
                    + "<p><a style='color:#fbbf24' href='" + APP_URL + "?v=153'>Tentar de novo</a></p></div></body></html>";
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

        if (b != null) w.restoreState(b); else w.loadUrl(APP_URL + "?v=153");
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
