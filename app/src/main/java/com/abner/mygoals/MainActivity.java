package com.abner.mygoals;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Atividade única do MyGoals: hospeda a interface web empacotada em assets/www.
 *
 * Decisões de segurança e compatibilidade:
 * - Só carrega file:///android_asset/www/ (conteúdo próprio). Outras navegações são bloqueadas.
 * - Rede bloqueada no WebView (o app é offline e não declara permissão INTERNET).
 * - A URL de origem NÃO deve mudar: o localStorage do WebView é indexado por origem e mudar
 *   a URL faria os dados atuais dos usuários "sumirem".
 * - A ponte JavaScript expõe apenas duas ações inofensivas (cor das barras e salvar backup).
 */
public class MainActivity extends Activity {
    private static final String APP_URL = "file:///android_asset/www/index.html";
    private static final String APP_URL_PREFIX = "file:///android_asset/www/";
    private static final int REQ_FILE_PICKER = 1207;
    private static final int REQ_SAVE_FILE = 1208;
    private static final String PENDING_BACKUP_FILE = "pending_backup.json";
    private static final String STATE_PENDING_BACKUP_PATH = "pending_backup_path";
    private static final String STATE_SAVE_IN_FLIGHT = "save_in_flight";
    private static final String DEFAULT_BACKUP_NAME = "mygoals-backup.json";
    private static final int MAX_BACKUP_NAME_LENGTH = 180;

    private FrameLayout root;
    private WebView webView;
    private ValueCallback<Uri[]> uploadCallback;
    private String pendingBackupPath;
    private boolean saveInFlight;
    private ExecutorService ioExecutor;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            pendingBackupPath = savedInstanceState.getString(STATE_PENDING_BACKUP_PATH);
            saveInFlight = pendingBackupPath != null
                    && savedInstanceState.getBoolean(STATE_SAVE_IN_FLIGHT, true);
        }
        boolean night = isNightMode();
        int bg = backgroundColor(night);
        applySystemBars(night);
        getWindow().setBackgroundDrawable(new ColorDrawable(bg));

        root = new FrameLayout(this);
        root.setBackgroundColor(bg);
        webView = new WebView(this);
        webView.setBackgroundColor(bg);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // Assets em file:///android_asset continuam acessíveis com estas opções desligadas.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT < 30) {
            disableLegacyFileUrlAccess(settings);
        }
        settings.setBlockNetworkLoads(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setDefaultTextEncodingName("UTF-8");
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new LocalOnlyClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (uploadCallback != null) uploadCallback.onReceiveValue(null);
                uploadCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(onlyImages(params) ? "image/*" : "*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "Selecionar arquivo"),
                            REQ_FILE_PICKER);
                } catch (ActivityNotFoundException error) {
                    uploadCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        webView.loadUrl(APP_URL);
    }

    private static boolean onlyImages(WebChromeClient.FileChooserParams params) {
        if (params == null) return false;
        String[] types = params.getAcceptTypes();
        if (types == null) return false;
        boolean any = false;
        for (String type : types) {
            if (type == null || type.trim().isEmpty()) continue;
            any = true;
            if (!type.trim().startsWith("image/")) return false;
        }
        return any;
    }

    private boolean isNightMode() {
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    /** API 30+ já desabilita estes flags por padrão; mantido para API 23–29. */
    @SuppressWarnings("deprecation")
    private static void disableLegacyFileUrlAccess(WebSettings settings) {
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
    }

    private static int backgroundColor(boolean dark) {
        return dark ? Color.rgb(17, 19, 23) : Color.rgb(245, 245, 247);
    }

    private void applySystemBars(boolean dark) {
        int color = backgroundColor(dark);
        if (Build.VERSION.SDK_INT < 35) {
            setSystemBarColorsLegacy(color);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().getDecorView();
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else {
            applyLightBarsLegacy(dark);
        }
    }

    /** Necessário em targetSdk 34 / API < 35; em targetSdk 35+ edge-to-edge substitui isto. */
    @SuppressWarnings("deprecation")
    private void setSystemBarColorsLegacy(int color) {
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
    }

    /** Fallback para API 23–29 antes do WindowInsetsController (API 30+). */
    @SuppressWarnings("deprecation")
    private void applyLightBarsLegacy(boolean dark) {
        int flags = 0;
        if (!dark) {
            flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    /** Bloqueia qualquer navegação para fora dos assets do aplicativo. */
    private class LocalOnlyClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request == null || request.getUrl() == null) return true;
            return !isAllowed(request.getUrl().toString());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return !isAllowed(url);
        }

        private boolean isAllowed(String url) {
            return url != null && (url.startsWith(APP_URL_PREFIX) || url.equals("about:blank"));
        }

        @TargetApi(26)
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // O processo de renderização morreu (ex.: pouca memória). Destaca a WebView
            // antes de recriar a tela; os dados ficam no localStorage e são recarregados.
            if (view != null) {
                detachFromParent(view);
                if (view == webView) {
                    webView = null;
                }
                view.destroy();
            }
            recreate();
            return true;
        }
    }

    /** Ponte mínima exposta à interface local. */
    private class Bridge {
        @JavascriptInterface
        public void setSystemBars(final boolean dark) {
            runOnUiThread(() -> {
                applySystemBars(dark);
                int bg = backgroundColor(dark);
                getWindow().setBackgroundDrawable(new ColorDrawable(bg));
                if (root != null) root.setBackgroundColor(bg);
                if (webView != null) webView.setBackgroundColor(bg);
            });
        }

        @JavascriptInterface
        public void saveFile(final String fileName, final String content) {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || saveInFlight) {
                    return;
                }
                if (content == null) {
                    notifySaveResult(false);
                    return;
                }
                saveInFlight = true;
                final String safeName = sanitizeFileName(fileName);
                final File cacheFile = pendingBackupFile();
                final byte[] payload = content.getBytes(StandardCharsets.UTF_8);
                getIoExecutor().execute(() -> {
                    boolean cached = writeCacheFile(cacheFile, payload);
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) {
                            saveInFlight = false;
                            pendingBackupPath = null;
                            deleteQuietly(cacheFile);
                            return;
                        }
                        if (!cached) {
                            saveInFlight = false;
                            pendingBackupPath = null;
                            deleteQuietly(cacheFile);
                            notifySaveResult(false);
                            return;
                        }
                        pendingBackupPath = cacheFile.getAbsolutePath();
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("application/json");
                        intent.putExtra(Intent.EXTRA_TITLE, safeName);
                        try {
                            startActivityForResult(intent, REQ_SAVE_FILE);
                        } catch (ActivityNotFoundException error) {
                            saveInFlight = false;
                            pendingBackupPath = null;
                            deleteQuietly(cacheFile);
                            notifySaveResult(false);
                        }
                    });
                });
            });
        }
    }

    private ExecutorService getIoExecutor() {
        if (ioExecutor == null || ioExecutor.isShutdown()) {
            ioExecutor = Executors.newSingleThreadExecutor();
        }
        return ioExecutor;
    }

    private File pendingBackupFile() {
        return new File(getCacheDir(), PENDING_BACKUP_FILE);
    }

    private File resolvePendingBackupFile() {
        File fallback = pendingBackupFile();
        if (pendingBackupPath == null) return fallback;
        File saved = new File(pendingBackupPath);
        return fallback.getAbsolutePath().equals(saved.getAbsolutePath()) ? saved : fallback;
    }

    private static String sanitizeFileName(String fileName) {
        if (fileName == null) return DEFAULT_BACKUP_NAME;
        String cleaned = fileName.trim().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        boolean hasJsonExt = cleaned.toLowerCase(Locale.ROOT).endsWith(".json");
        String initialStem = hasJsonExt ? cleaned.substring(0, cleaned.length() - 5).trim() : cleaned;
        if (initialStem.isEmpty() || initialStem.matches("^\\.+$")) {
            return DEFAULT_BACKUP_NAME;
        }
        if (cleaned.length() > MAX_BACKUP_NAME_LENGTH) {
            String ext = hasJsonExt ? cleaned.substring(cleaned.length() - 5) : "";
            int maxStem = MAX_BACKUP_NAME_LENGTH - ext.length();
            String stem = cleaned.substring(0, maxStem).trim();
            if (!stem.isEmpty() && Character.isHighSurrogate(stem.charAt(stem.length() - 1))) {
                stem = stem.substring(0, stem.length() - 1).trim();
            }
            if (stem.isEmpty() || stem.matches("^\\.+$")) {
                return DEFAULT_BACKUP_NAME;
            }
            cleaned = stem + ext;
        }
        return cleaned;
    }

    private static boolean writeCacheFile(File file, byte[] payload) {
        try (OutputStream out = new FileOutputStream(file, false)) {
            out.write(payload);
            out.flush();
            return true;
        } catch (IOException | SecurityException error) {
            return false;
        }
    }

    private static boolean copyFileToUri(File source, ContentResolver resolver, Uri targetUri) {
        if (!source.isFile()) return false;
        try (InputStream in = new FileInputStream(source);
                OutputStream out = resolver.openOutputStream(targetUri, "wt")) {
            if (out == null) return false;
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            out.flush();
            return true;
        } catch (IOException | SecurityException error) {
            return false;
        }
    }

    private static void deleteQuietly(File file) {
        if (file != null && file.exists()) {
            // Best-effort cleanup of internal cache payload.
            file.delete();
        }
    }

    private static void detachFromParent(View view) {
        ViewParent parent = view.getParent();
        if (parent instanceof ViewGroup) {
            ((ViewGroup) parent).removeView(view);
        }
    }

    private void notifySaveResult(boolean ok) {
        if (webView == null) return;
        webView.evaluateJavascript(
                "window.MGApp&&MGApp.onNativeSave&&MGApp.onNativeSave(" + ok + ")", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (pendingBackupPath != null) {
            outState.putString(STATE_PENDING_BACKUP_PATH, pendingBackupPath);
        }
        outState.putBoolean(STATE_SAVE_IN_FLIGHT, saveInFlight);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_PICKER) {
            if (uploadCallback != null) {
                uploadCallback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                uploadCallback = null;
            }
        } else if (requestCode == REQ_SAVE_FILE) {
            final File sourceFile = resolvePendingBackupFile();
            pendingBackupPath = null;
            if (resultCode != RESULT_OK) {
                // Cancelamento pelo usuário: remove o cache temporário sem exibir erro.
                saveInFlight = false;
                deleteQuietly(sourceFile);
                return;
            }
            if (data == null || data.getData() == null) {
                saveInFlight = false;
                deleteQuietly(sourceFile);
                notifySaveResult(false);
                return;
            }
            final Uri targetUri = data.getData();
            final ContentResolver resolver = getApplicationContext().getContentResolver();
            getIoExecutor().execute(() -> {
                boolean ok = false;
                try {
                    ok = copyFileToUri(sourceFile, resolver, targetUri);
                } finally {
                    deleteQuietly(sourceFile);
                }
                final boolean result = ok;
                runOnUiThread(() -> {
                    saveInFlight = false;
                    if (!isFinishing() && !isDestroyed()) {
                        notifySaveResult(result);
                    }
                });
            });
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(window.MGApp&&MGApp.handleBack)?MGApp.handleBack():'exit'",
                value -> {
                    if (value == null || "\"exit\"".equals(value) || "null".equals(value)) finish();
                });
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.evaluateJavascript("window.MGApp&&MGApp.flush&&MGApp.flush()", null);
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("window.MGApp&&MGApp.onResume&&MGApp.onResume()", null);
        }
    }

    @Override
    protected void onDestroy() {
        if (uploadCallback != null) {
            uploadCallback.onReceiveValue(null);
            uploadCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.loadUrl("about:blank");
            webView.removeJavascriptInterface("AndroidBridge");
            detachFromParent(webView);
            webView.destroy();
            webView = null;
        }
        if (ioExecutor != null) {
            ioExecutor.shutdown();
            ioExecutor = null;
        }
        root = null;
        super.onDestroy();
    }
}
