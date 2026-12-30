package br.pablo.escalas;
import android.app.Activity;import android.os.Bundle;import android.webkit.*;import android.content.Intent;import android.net.Uri;import android.view.KeyEvent;
public class MainActivity extends Activity{
 WebView w;
 public void onCreate(Bundle b){super.onCreate(b);w=new WebView(this);setContentView(w);
  WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);
  s.setCacheMode(WebSettings.LOAD_DEFAULT);s.setSupportMultipleWindows(true);s.setJavaScriptCanOpenWindowsAutomatically(true);
  s.setMediaPlaybackRequiresUserGesture(false);
  w.addJavascriptInterface(new Object(){},"AndroidEscalas");
  w.setWebViewClient(new WebViewClient(){
   public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){String u=r.getUrl().toString();
    if(u.contains("pablito331.github.io/escalas")||u.contains("firebaseapp.com")||u.contains("accounts.google.com"))return false;
    try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(u)));return true;}catch(Exception e){return false;}}});
  w.setWebChromeClient(new WebChromeClient(){
   public boolean onCreateWindow(WebView v,boolean d,boolean u,android.os.Message m){
    WebView child=new WebView(MainActivity.this);child.getSettings().setJavaScriptEnabled(true);child.getSettings().setDomStorageEnabled(true);
    child.setWebViewClient(new WebViewClient(){public boolean shouldOverrideUrlLoading(WebView cv,WebResourceRequest r){w.loadUrl(r.getUrl().toString());return true;}});
    WebView.WebViewTransport t=(WebView.WebViewTransport)m.obj;t.setWebView(child);m.sendToTarget();return true;}});
  if(b!=null)w.restoreState(b);else w.loadUrl("https://pablito331.github.io/escalas/");}
 public void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);w.saveState(b);}
 public boolean onKeyDown(int c,KeyEvent e){if(c==KeyEvent.KEYCODE_BACK&&w.canGoBack()){w.goBack();return true;}return super.onKeyDown(c,e);}
}
