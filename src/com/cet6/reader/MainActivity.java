package com.cet6.reader;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.res.AssetFileDescriptor;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

public class MainActivity extends Activity {
    private WebView webView;
    private long lastBackPress = 0L;

    private MediaPlayer mediaPlayer = null;
    private String currentAudioPath = "";
    private float currentSpeed = 1.0f;
    private boolean mediaPrepared = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            window.setStatusBarColor(Color.parseColor("#073b32"));
            window.setNavigationBarColor(Color.parseColor("#fffdf9"));
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            View decor = window.getDecorView();
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }

        FrameLayout root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Color.parseColor("#073b32"));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setBackgroundColor(Color.parseColor("#f4f6f3"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setBlockNetworkLoads(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AppBridge(), "AndroidApp");
        webView.addJavascriptInterface(new AudioBridge(), "AndroidAudio");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                return !url.startsWith("file:///android_asset/");
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return url == null || !url.startsWith("file:///android_asset/");
            }
        });

        webView.setWebChromeClient(new WebChromeClient());

        root.addView(webView);
        setContentView(root);

        webView.loadUrl("file:///android_asset/index.html");
    }

    private synchronized void releasePlayer() {
        mediaPrepared = false;
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
        currentAudioPath = "";
    }

    private void applySpeedLocked() {
        if (mediaPlayer != null && mediaPrepared && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                boolean wasPlaying = mediaPlayer.isPlaying();
                PlaybackParams params = mediaPlayer.getPlaybackParams();
                params.setSpeed(currentSpeed);
                mediaPlayer.setPlaybackParams(params);
                if (!wasPlaying && mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
            } catch (Exception ignored) {}
        }
    }

    public class AudioBridge {
        @JavascriptInterface
        public synchronized String load(String assetPath) {
            try {
                if (assetPath == null || assetPath.isEmpty()) {
                    releasePlayer();
                    return "{\"ok\":false,\"error\":\"empty\"}";
                }
                if (assetPath.equals(currentAudioPath) && mediaPlayer != null && mediaPrepared) {
                    return "{\"ok\":true,\"duration\":" + mediaPlayer.getDuration() + "}";
                }
                releasePlayer();
                AssetFileDescriptor afd = getAssets().openFd(assetPath);
                MediaPlayer mp = new MediaPlayer();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    mp.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build());
                }
                mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                afd.close();
                mp.prepare();
                mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                    @Override
                    public void onCompletion(MediaPlayer m) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) {
                                    webView.evaluateJavascript("window.__onAudioEnded && window.__onAudioEnded()", null);
                                }
                            }
                        });
                    }
                });
                mediaPlayer = mp;
                currentAudioPath = assetPath;
                mediaPrepared = true;
                return "{\"ok\":true,\"duration\":" + mp.getDuration() + "}";
            } catch (Exception e) {
                releasePlayer();
                String msg = e.getMessage() == null ? "load_failed" : e.getMessage().replace("\"", "'");
                return "{\"ok\":false,\"error\":\"" + msg + "\"}";
            }
        }

        @JavascriptInterface
        public synchronized boolean play() {
            if (mediaPlayer == null || !mediaPrepared) return false;
            try {
                if (!mediaPlayer.isPlaying()) {
                    mediaPlayer.start();
                    if (Math.abs(currentSpeed - 1.0f) > 0.01f) {
                        applySpeedLocked();
                    }
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public synchronized boolean pause() {
            if (mediaPlayer == null || !mediaPrepared) return false;
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public synchronized boolean seekTo(int ms) {
            if (mediaPlayer == null || !mediaPrepared) return false;
            try {
                int dur = mediaPlayer.getDuration();
                int target = Math.max(0, Math.min(ms, dur));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    mediaPlayer.seekTo(target, MediaPlayer.SEEK_CLOSEST);
                } else {
                    mediaPlayer.seekTo(target);
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public synchronized boolean setSpeed(float speed) {
            currentSpeed = Math.max(0.5f, Math.min(2.0f, speed));
            if (mediaPlayer != null && mediaPrepared && mediaPlayer.isPlaying()) {
                applySpeedLocked();
            }
            return true;
        }

        @JavascriptInterface
        public synchronized void stop() {
            releasePlayer();
        }

        @JavascriptInterface
        public synchronized String getState() {
            if (mediaPlayer == null || !mediaPrepared) {
                return "{\"ready\":false,\"playing\":false,\"position\":0,\"duration\":0,\"speed\":" + currentSpeed + "}";
            }
            try {
                boolean playing = mediaPlayer.isPlaying();
                int pos = mediaPlayer.getCurrentPosition();
                int dur = mediaPlayer.getDuration();
                return "{\"ready\":true,\"playing\":" + playing
                        + ",\"position\":" + pos
                        + ",\"duration\":" + dur
                        + ",\"speed\":" + currentSpeed + "}";
            } catch (Exception e) {
                return "{\"ready\":false,\"playing\":false,\"position\":0,\"duration\":0,\"speed\":" + currentSpeed + "}";
            }
        }
    }

    public class AppBridge {
        @JavascriptInterface
        public void setSystemBars(final String statusHex, final String navHex, final boolean lightNav) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Window w = getWindow();
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            w.setStatusBarColor(Color.parseColor(statusHex));
                            w.setNavigationBarColor(Color.parseColor(navHex));
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            View decor = w.getDecorView();
                            int flags = decor.getSystemUiVisibility();
                            if (lightNav) {
                                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            } else {
                                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            }
                            decor.setSystemUiVisibility(flags);
                        }
                    } catch (Exception ignored) {
                    }
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ return window.__handleAndroidBack ? window.__handleAndroidBack() : false; })()",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPress < 2000L) {
                            finish();
                        } else {
                            lastBackPress = now;
                            Toast.makeText(MainActivity.this, "再按一次返回键退出", Toast.LENGTH_SHORT).show();
                        }
                    });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        releasePlayer();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
