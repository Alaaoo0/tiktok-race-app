package com.tiktokrace.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        webView.setWebViewClient(new WebViewClient());
        webView.setBackgroundColor(Color.BLACK);

        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        Intent svc = new Intent(this, NodeService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svc);
        } else {
            startService(svc);
        }

        waitForServer();
    }

    private void waitForServer() {
        new Thread(() -> {
            for (int i = 0; i < 60; i++) {
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL("http://127.0.0.1:3000").openConnection();
                    conn.setConnectTimeout(400);
                    conn.setReadTimeout(400);
                    if (conn.getResponseCode() == 200) {
                        runOnUiThread(() -> webView.loadUrl("http://127.0.0.1:3000"));
                        return;
                    }
                } catch (Exception ignored) {}
                try { Thread.sleep(500); } catch (InterruptedException ignored) {}
            }
            runOnUiThread(() -> webView.loadUrl("http://127.0.0.1:3000"));
        }).start();
    }
}
