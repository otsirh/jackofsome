package test.view;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.*;

/** A view as messengers have one. What an app adds to it goes by the extras: `downloads` listens, `storage` is there, `dialogs` are shown. */
public class MainActivity extends Activity {
  private ValueCallback<Uri[]> chosen;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    WebView.setWebContentsDebuggingEnabled(true);
    final WebView view = new WebView(this);
    view.getSettings().setJavaScriptEnabled(true);
    view.getSettings().setDomStorageEnabled(getIntent().getBooleanExtra("storage", false));
    view.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView in, WebResourceRequest asked) { Log.i("VIEWER", "goes to " + asked.getUrl()); return false; }
      @Override public void onPageStarted(WebView in, String url, android.graphics.Bitmap icon) { Log.i("VIEWER", "page " + url); }
    });
    if (getIntent().getBooleanExtra("dialogs", false)) view.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView in, ValueCallback<Uri[]> callback, FileChooserParams asked) {
        Log.i("VIEWER", "chooser " + String.join(",", asked.getAcceptTypes()) + " mode " + asked.getMode());
        chosen = callback;
        startActivityForResult(asked.createIntent(), 1);
        return true;
      }
    });
    if (getIntent().getBooleanExtra("downloads", false)) view.setDownloadListener(new DownloadListener() {
      @Override public void onDownloadStart(String url, String agent, String disposition, String type, long length) { Log.i("VIEWER", "download " + url + " | " + disposition + " | " + type + " | " + length); }
    });
    setContentView(view);
    view.loadUrl(getIntent().getDataString());
  }

  @Override protected void onActivityResult(int request, int result, android.content.Intent data) {
    if (chosen != null) chosen.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
    chosen = null;
  }
}
