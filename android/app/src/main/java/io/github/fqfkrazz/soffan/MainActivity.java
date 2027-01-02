package io.github.fqfkrazz.soffan;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The same app as on a Samsung TV, in a WebView, with a real video player behind it. For Google TV, phones and
 * tablets. host.js in the assets is the other end of everything here, and app/js/host.js tells what it is for.
 *
 * Only the page of the app itself can reach this, not a trailer that is shown inside it: the messages are bound to the
 * address of the app.
 */
public final class MainActivity extends Activity {
    private static final String TAG = "Soffan";
    private static final int BACKGROUND = 0xFF10121A; // as in the style sheet
    private static final int PICTURE = 1;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService workers = Executors.newCachedThreadPool();
    private FrameLayout root;
    private WebView web;
    private FilmPlayer film;
    private JavaScriptReplyProxy page;
    private boolean keyboard; // is on the screen
    private boolean touch; // a phone or a tablet, and not a TV
    private boolean covered; // by a film or something else that has the whole screen
    private ValueCallback<Uri[]> chosen; // waits for the user to choose a picture

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        touch = isTouch();
        if (touch) prepareScreen();
        else setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
        setContentView(root);
        if (touch) arrangeScreen();
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            TextView text = new TextView(this);
            text.setText(R.string.old_webview);
            text.setTextSize(24);
            text.setGravity(Gravity.CENTER);
            root.addView(text, fill());
            return;
        }

        SurfaceView surface = new SurfaceView(this);
        root.addView(surface, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER));
        film = new FilmPlayer(this, root, surface, this::tell);
        watchKeyboard();
        openPage();
    }

    private boolean isDebuggable() {
        return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private boolean isTouch() {
        // The emulator that the tests use is no TV, so they have to say when it should be one.
        if (isDebuggable() && getIntent().getBooleanExtra("tv", false)) return false;
        return getSystemService(UiModeManager.class).getCurrentModeType() != Configuration.UI_MODE_TYPE_TELEVISION
            && !getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            && getResources().getConfiguration().touchscreen == Configuration.TOUCHSCREEN_FINGER;
    }

    /* ---------- the screen of a phone or a tablet ---------- */

    /** The page is between the bars of the system, and above the keyboard. */
    @SuppressWarnings("deprecation") // the colours are for Android 14 and older
    private void prepareScreen() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        window.setStatusBarColor(BACKGROUND);
        window.setNavigationBarColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= 28) {
            window.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        if (Build.VERSION.SDK_INT < 30) return; // does it by itself
        window.setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            int kinds = WindowInsets.Type.ime();
            if (!covered) kinds |= WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
            Insets room = insets.getInsets(kinds);
            view.setPadding(room.left, room.top, room.right, room.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    /** A film has the whole screen, and on a phone it is always sideways. */
    @SuppressWarnings("deprecation") // the last part is for Android 10 and older
    private void arrangeScreen() {
        boolean phone = getResources().getConfiguration().smallestScreenWidthDp < 600;
        setRequestedOrientation(covered && phone ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
        root.setBackgroundColor(covered ? Color.BLACK : BACKGROUND);
        View outermost = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = outermost.getWindowInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (covered) bars.hide(WindowInsets.Type.systemBars());
            else bars.show(WindowInsets.Type.systemBars());
            root.requestApplyInsets();
        } else {
            outermost.setSystemUiVisibility(!covered ? View.SYSTEM_UI_FLAG_VISIBLE : View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    /** What was chosen in the system's own list of pictures. The app sees that one and no other. */
    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICTURE || chosen == null) return;
        Uri[] found = WebChromeClient.FileChooserParams.parseResult(result, data);
        // Another app answers, and it must not be able to point at the files of this one.
        boolean fine = found != null && found.length == 1 && "content".equals(found[0].getScheme());
        chosen.onReceiveValue(fine ? found : null);
        chosen = null;
    }

    /** The page has to know when the keyboard is closed, or a field would go on waiting for what is written. */
    private void watchKeyboard() {
        if (Build.VERSION.SDK_INT < 30) return; // see openPage
        // The outermost view, because those inside it are not told.
        getWindow().getDecorView().setOnApplyWindowInsetsListener((view, insets) -> {
            boolean shown = insets.isVisible(WindowInsets.Type.ime());
            if (keyboard && !shown) event("written");
            keyboard = shown;
            return view.onApplyWindowInsets(insets);
        });
    }

    private static FrameLayout.LayoutParams fill() {
        return new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
    }

    private void openPage() {
        WebView.setWebContentsDebuggingEnabled(isDebuggable());
        web = new WebView(this) {
            /*
             * Android 10 and older do not tell when the keyboard is closed, but the key for Back comes here on its way to
             * it. When there is no keyboard the page has dealt with the key already, as it was pressed and not let go.
             */
            @Override
            public boolean onKeyPreIme(int key, KeyEvent event) {
                if (Build.VERSION.SDK_INT < 30 && key == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) event("written");
                return super.onKeyPreIme(key, event);
            }
        };
        web.setBackgroundColor(Color.TRANSPARENT); // the film is behind
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100); // the pages have one size, whatever the TV is set to
        // The pages are drawn for 1920 by 1080, and made to fit.
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);

        Pages pages = new Pages(this, this::start);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return pages.answer(request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame(); // the app never leaves its own page
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Short of memory, most likely. It starts over instead of taking everything down.
                film.stop();
                page = null;
                covered = false;
                if (touch) arrangeScreen();
                root.removeView(web);
                web.destroy();
                openPage();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); // instead of a grey play button
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
                if (!touch) return false;
                if (chosen != null) chosen.onReceiveValue(null);
                chosen = done;
                try {
                    startActivityForResult(params.createIntent(), PICTURE);
                } catch (ActivityNotFoundException e) {
                    chosen = null;
                    return false;
                }
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(web, "SoffanPort", Collections.singleton(Pages.ORIGIN),
            (view, message, origin, isMainFrame, reply) -> {
                if (!isMainFrame || message.getData() == null) return;
                page = reply;
                try {
                    receive(new JSONObject(message.getData()));
                } catch (JSONException e) {
                    Log.w(TAG, "a message that makes no sense");
                }
            });
        root.addView(web, fill());
        web.requestFocus();
        web.loadUrl(Pages.ORIGIN + "/index.html");
    }

    /** What host.js has to know from the start. Called on a thread of the WebView. */
    private JSONObject start() {
        try {
            return new JSONObject().put("address", Net.homeAddress()).put("can", Codecs.describe(this)).put("touch", touch);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** Sends a message to the page. */
    private void tell(JSONObject message) {
        main.post(() -> {
            if (page != null && web != null) page.postMessage(message.toString());
        });
    }

    private void receive(JSONObject message) throws JSONException {
        switch (message.getString("do")) {
            case "seerr":
                workers.execute(() -> answer(message, Net.seerr(message)));
                break;
            case "probe":
                workers.execute(() -> answer(message, Net.probe(message)));
                break;
            case "keyboard":
                // The WebView needs a moment to notice that there is a field to write in.
                web.postDelayed(() -> getSystemService(InputMethodManager.class).showSoftInput(web, 0), 200);
                break;
            case "cover":
                covered = message.getBoolean("on");
                if (touch) arrangeScreen();
                break;
            case "leave":
                finish();
                break;
            default:
                film.receive(message);
        }
    }

    private void answer(JSONObject question, JSONObject answer) {
        try {
            tell(answer.put("id", question.getInt("id")));
        } catch (JSONException e) {
            Log.w(TAG, "a question without a number");
        }
    }

    private void event(String name) {
        try {
            tell(new JSONObject().put("event", name));
        } catch (JSONException e) { /* cannot happen */ }
    }

    private void press(int code) {
        try {
            tell(new JSONObject().put("event", "key").put("code", code));
        } catch (JSONException e) { /* cannot happen */ }
    }

    /** The keys that a web page does not get, with the numbers they have on a Samsung TV (app/js/nav.js). */
    private static int samsungKey(int key) {
        switch (key) {
            case KeyEvent.KEYCODE_BACK: return 10009;
            case KeyEvent.KEYCODE_DPAD_CENTER: return 13;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return 10252;
            case KeyEvent.KEYCODE_MEDIA_PLAY: return 415;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return 19;
            case KeyEvent.KEYCODE_MEDIA_STOP: return 413;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return 417;
            case KeyEvent.KEYCODE_MEDIA_REWIND: return 412;
            default: return 0;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = samsungKey(event.getKeyCode());
        if (code == 0 || page == null) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) press(code);
        return true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        web.requestFocus();
        workers.execute(() -> {
            try {
                tell(new JSONObject().put("event", "address").put("address", Net.homeAddress()));
            } catch (JSONException e) { /* cannot happen */ }
        });
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (film != null) film.pause();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (film != null) film.release();
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        workers.shutdownNow();
        super.onDestroy();
    }
}
