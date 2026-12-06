package dev.oein.ilceremote;

import com.github.ma1co.openmemories.framework.DeviceInfo;

import org.json.JSONException;
import org.json.JSONObject;

import fi.iki.elonen.NanoHTTPD;

/** HTTP API for the viewer app. */
public class ApiServer extends NanoHTTPD {
    public static final int PORT = 8080;

    private static final java.util.regex.Pattern PHOTO_PATH =
            java.util.regex.Pattern.compile("^/api/photos/(\\d+)(?:/(thumb|micro|small|preview|full|raw))?$");
    private static final java.util.regex.Pattern MOVIE_PATH =
            java.util.regex.Pattern.compile("^/api/movies/(\\d+)/(thumb|file)$");

    private final LiveView liveView;
    private final PhotoLibrary photos;
    private final CameraControl camera;
    /** The current event, for photo download names (date_name_0001.jpg). */
    private final EventNaming events;
    /** Debug: renders the camera's screen as PNG, given a live view JPEG (or null) for the background. */
    public interface ScreenCapture {
        byte[] capture(byte[] liveViewJpeg) throws Exception;
    }

    private ScreenCapture screenCapture;
    private final MovieLibrary movies = new MovieLibrary();


    public void setScreenCapture(ScreenCapture capture) {
        screenCapture = capture;
    }

    /** Debug builds only: lets tools/dev-install.sh close the app cleanly without losing Wi-Fi/adb. */
    private final Runnable debugExit;

    public ApiServer(LiveView liveView, PhotoLibrary photos, CameraControl camera, Runnable debugExit) {
        super(PORT);
        this.liveView = liveView;
        this.photos = photos;
        this.events = new EventNaming(photos);
        this.camera = camera;
        this.debugExit = debugExit;
    }

    @Override
    public Response serve(IHTTPSession session) {
        try {
            String uri = session.getUri();
            if (isCrossSiteWrite(session)) {
                // Any web page the phone opens could POST here (CORS does not stop a "simple" POST):
                // shoot, delete or save a Wi-Fi network. Only the camera's own page may change things.
                Logger.info("Rejected cross-site " + session.getMethod() + " " + uri
                        + " from " + session.getHeaders().get("origin"));
                return newFixedLengthResponse(Response.Status.FORBIDDEN, MIME_PLAINTEXT, "outra origem");
            }
            if ("/api/info".equals(uri)) {
                return json(info());
            }
            if ("/api/camera".equals(uri)) {
                // cameraId in every state poll: the phone notices at once that 192.168.122.1 is now another body
                if (session.getMethod() == Method.POST) {
                    return json(camera.apply(new JSONObject(body(session))).put("cameraId", currentCameraId()));
                }
                return json(camera.state().put("cameraId", currentCameraId()));
            }
            if ("/api/camera/shutter".equals(uri) && session.getMethod() == Method.POST) {
                return json(camera.shoot());
            }
            if ("/api/camera/movie".equals(uri) && session.getMethod() == Method.POST) {
                JSONObject request = new JSONObject(body(session));
                return json(camera.movie(request.optString("action", "toggle")));
            }
            if ("/api/camera/focus".equals(uri) && session.getMethod() == Method.POST) {
                JSONObject request = new JSONObject(body(session));
                return json(camera.focus(!"stop".equals(request.optString("action", "start"))));
            }
            if ("/api/camera/focusdrive".equals(uri) && session.getMethod() == Method.POST) {
                JSONObject request = new JSONObject(body(session));
                return json(camera.focusDrive(request.optString("direction"), request.optInt("speed", 0)));
            }
            if ("/api/camera/zoom".equals(uri) && session.getMethod() == Method.POST) {
                JSONObject request = new JSONObject(body(session));
                if (request.has("target")) {
                    return json(camera.zoomTo(request.getDouble("target")));
                }
                return json(camera.zoom(request.optString("direction"), request.optInt("speed", 0)));
            }
            if ("/api/camera/magnify".equals(uri) && session.getMethod() == Method.POST) {
                JSONObject request = new JSONObject(body(session));
                return json(camera.magnify(request.optString("action"), request.optDouble("dx", 0),
                        request.optDouble("dy", 0)));
            }
            if ("/api/camera/params".equals(uri)) {
                return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, camera.rawParameters());
            }
            if ("/api/photos".equals(uri)) {
                java.util.Map<String, String> params = session.getParms();
                int offset = Math.max(0, intParam(params, "offset", 0));
                int limit = Math.max(1, Math.min(500, intParam(params, "limit", 100)));
                return json(photos.list(offset, limit).put("cameraId", currentCameraId()));
            }
            if ("/api/event".equals(uri)) {
                if (session.getMethod() == Method.POST) {
                    return json(events.start(new JSONObject(body(session)).optString("name", "")));
                }
                return json(events.state());
            }
            if ("/api/buttons".equals(uri)) {
                if (session.getMethod() == Method.POST) {
                    JSONObject request = new JSONObject(body(session));
                    return json(ButtonMap.set(request.getString("key"), request.getString("action")));
                }
                return json(ButtonMap.state());
            }
            if ("/api/keys".equals(uri)) {
                return json(RemoteButtons.keyLog());
            }
            if ("/api/remote".equals(uri)) {
                if (session.getMethod() == Method.POST) {
                    JSONObject request = new JSONObject(body(session));
                    // The phone says which camera it means: a ★ meant for another body is refused (400)
                    String expected = request.optString("cameraId", "");
                    if (expected.length() > 0 && !expected.equals(currentCameraId())) {
                        throw new IllegalArgumentException("outra câmera");
                    }
                    if ("highlight".equals(request.optString("action"))) {
                        RemoteButtons.toggleHighlight(request.getString("key"));
                    }
                }
                // cameraId: the phone applies ★ and button presses only to the camera that sent them
                return json(RemoteButtons.state().put("cameraId", currentCameraId()));
            }
            if ("/api/wifi".equals(uri) && wifi != null) {
                if (session.getMethod() == Method.POST) {
                    JSONObject request = new JSONObject(body(session));
                    String action = request.optString("action");
                    String ssid = request.optString("ssid");
                    if ("add".equals(action)) {
                        return json(wifi.add(ssid, request.optString("password")));
                    }
                    if ("prefer".equals(action)) {
                        return json(wifi.prefer(ssid));
                    }
                    if ("forget".equals(action)) {
                        return json(wifi.forget(ssid));
                    }
                    throw new IllegalArgumentException("Ação desconhecida: " + action);
                }
                return json(wifi.state());
            }
            if ("/api/photos/delete".equals(uri) && session.getMethod() == Method.POST) {
                return json(deletePhotos(new JSONObject(body(session)).getJSONArray("ids")));
            }
            java.util.regex.Matcher photo = PHOTO_PATH.matcher(uri);
            if (photo.matches()) {
                return photo(Long.parseLong(photo.group(1)), photo.group(2));
            }
            if ("/api/movies".equals(uri)) {
                java.util.Map<String, String> params = session.getParms();
                int offset = Math.max(0, intParam(params, "offset", 0));
                int limit = Math.max(1, Math.min(500, intParam(params, "limit", 100)));
                return json(movies.list(offset, limit));
            }
            java.util.regex.Matcher movie = MOVIE_PATH.matcher(uri);
            if (movie.matches()) {
                return movie(Long.parseLong(movie.group(1)), movie.group(2), session);
            }
            if ("/api/liveview".equals(uri)) {
                return liveViewStream();
            }
            if ("/api/liveview.jpg".equals(uri)) {
                return liveViewFrame();
            }
            if (uri.startsWith("/api/debug/") && BuildConfig.DEBUG) {
                return debug(uri, session);
            }
            if (!uri.startsWith("/api/") && webAssets != null) {
                return webFile(uri, session);
            }
            return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found: " + uri);
        } catch (IllegalArgumentException e) {
            return newFixedLengthResponse(Response.Status.BAD_REQUEST, MIME_PLAINTEXT, e.toString());
        } catch (Exception e) {
            Logger.error("API " + session.getUri() + " failed", e);
            return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, e.toString());
        }
    }

    // --- web app -----------------------------------------------------------------------------------
    // The phone app's features as a web app (assets/web), for any browser; "/" is its page.

    private android.content.res.AssetManager webAssets;

    public void setWebAssets(android.content.res.AssetManager assets) {
        webAssets = assets;
    }

    private volatile WifiNetworks wifi;

    void setWifi(WifiNetworks wifi) {
        this.wifi = wifi;
    }

    /** Files only change with the app, so its version is their ETag. */
    private static final String WEB_ETAG = "\"" + BuildConfig.VERSION_CODE + "\"";

    private Response webFile(String uri, IHTTPSession session) {
        String path = "/".equals(uri) ? "index.html" : uri.substring(1);
        if (path.contains("..")) {
            return notFound();
        }
        if (WEB_ETAG.equals(session.getHeaders().get("if-none-match"))) {
            Response unchanged = newFixedLengthResponse(Response.Status.NOT_MODIFIED, MIME_PLAINTEXT, "");
            unchanged.addHeader("ETag", WEB_ETAG);
            return unchanged;
        }
        // The build stores a gzipped copy of the text files: send that when the browser takes it,
        // which saves the camera both the bytes over its slow Wi-Fi and compressing them each time
        String encodings = session.getHeaders().get("accept-encoding");
        boolean gzip = false;
        byte[] data = null;
        if (encodings != null && encodings.contains("gzip")) {
            data = readAsset("web/" + path + ".gzip");
            gzip = data != null;
        }
        if (data == null) {
            data = readAsset("web/" + path);
        }
        if (data == null) {
            return notFound();
        }
        Response response = newFixedLengthResponse(Response.Status.OK, webType(path),
                new java.io.ByteArrayInputStream(data), data.length);
        if (gzip) {
            response.addHeader("Content-Encoding", "gzip"); // see useGzipWhenAccepted
        }
        response.addHeader("Vary", "Accept-Encoding");
        response.addHeader("ETag", WEB_ETAG);
        response.addHeader("Cache-Control", "no-cache"); // revalidate: a 304 costs next to nothing
        return response;
    }

    /** NanoHTTPD gzips text responses itself: not the ones that already are. */
    @Override
    protected boolean useGzipWhenAccepted(Response r) {
        return r.getHeader("Content-Encoding") == null && super.useGzipWhenAccepted(r);
    }

    /** The asset's bytes, or null if there's no such file. */
    private byte[] readAsset(String name) {
        try {
            java.io.InputStream in = webAssets.open(name);
            try {
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) > 0) {
                    out.write(buffer, 0, n);
                }
                return out.toByteArray();
            } finally {
                in.close();
            }
        } catch (java.io.IOException e) {
            return null;
        }
    }

    private static String webType(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    private Response debug(String uri, IHTTPSession session) throws InterruptedException {
        java.util.Map<String, String> params = session.getParms();
        if ("/api/debug/exit".equals(uri) && debugExit != null) {
            debugExit.run();
            return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, "Exiting");
        }
        if ("/api/debug/stats".equals(uri)) {
            return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, liveView.stats() + "\n");
        }
        if ("/api/debug/liveview".equals(uri)) {
            String result = liveView.reconfigure(intParam(params, "w", 0), intParam(params, "h", 0),
                    intParam(params, "rate", -1), intParam(params, "interval", 0));
            return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, result + "\n");
        }
        if ("/api/debug/screenshot".equals(uri) && screenCapture != null) {
            byte[] background = null;
            if (liveView.isRunning()) {
                liveView.addClient();
                try {
                    LiveView.Frame frame = liveView.awaitFrame(0, 3000);
                    background = frame == null ? null : frame.jpeg;
                } finally {
                    liveView.removeClient();
                }
            }
            byte[] png;
            try {
                png = screenCapture.capture(background);
            } catch (Exception e) {
                throw new IllegalStateException("Screen capture failed", e);
            }
            return newFixedLengthResponse(Response.Status.OK, "image/png", new java.io.ByteArrayInputStream(png), png.length);
        }
        if ("/api/debug/file".equals(uri)) {
            // Download any file the app can read, e.g. /system/app/*.odex for reverse engineering
            java.io.File file = new java.io.File(String.valueOf(params.get("path")));
            if (!file.isFile() || !file.canRead()) {
                return notFound();
            }
            try {
                return newFixedLengthResponse(Response.Status.OK, "application/octet-stream",
                        new java.io.FileInputStream(file), file.length());
            } catch (java.io.FileNotFoundException e) {
                return notFound();
            }
        }
        if ("/api/debug/resources".equals(uri)) {
            return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT,
                    SystemResources.list(intParam(params, "from", 0x01080000), intParam(params, "count", 0x1000)));
        }
        if ("/api/debug/drawable".equals(uri)) {
            byte[] png = SystemResources.renderPng(intParam(params, "id", 0), intParam(params, "state", 0));
            return png == null ? notFound() : newFixedLengthResponse(Response.Status.OK, "image/png",
                    new java.io.ByteArrayInputStream(png), png.length);
        }
        if ("/api/debug/beep".equals(uri)) {
            // Try a beep method (tone|track|sony); set=1 also makes it the one movies use
            String method = params.get("method") != null ? params.get("method") : Beeper.getMethod();
            if ("1".equals(params.get("set"))) {
                Beeper.setMethod(method);
            }
            Beeper.play(method, intParam(params, "count", 1));
            return newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, "Beep " + method + "\n");
        }
        if ("/api/debug/blob".equals(uri)) {
            // Raw throughput test: stream `size` zero bytes
            int size = intParam(params, "size", 1000000);
            return newFixedLengthResponse(Response.Status.OK, "application/octet-stream",
                    new java.io.ByteArrayInputStream(new byte[size]), size);
        }
        return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found: " + uri);
    }

    private static int intParam(java.util.Map<String, String> params, String name, int fallback) {
        try {
            String value = params.get(name);
            if (value == null) {
                return fallback;
            }
            return value.startsWith("0x") ? (int) Long.parseLong(value.substring(2), 16) : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private Response photo(long id, String kind) throws JSONException, java.io.IOException {
        if (kind == null) {
            JSONObject details = photos.details(id);
            return details == null ? notFound() : json(details);
        }
        Response response;
        if ("full".equals(kind) || "raw".equals(kind)) {
            java.io.File file = photos.file(id, "raw".equals(kind) ? "ARW" : "JPG");
            if (file == null) {
                return notFound();
            }
            response = newFixedLengthResponse(Response.Status.OK,
                    "raw".equals(kind) ? "image/x-sony-arw" : "image/jpeg",
                    new java.io.FileInputStream(file), file.length());
            response.addHeader("Content-Disposition", "inline; filename=\"" + events.downloadName(file) + "\"");
            // The name changes with the event, so the original isn't cached under the old one
            response.addHeader("Cache-Control", "no-cache");
            response.addHeader("Access-Control-Allow-Origin", "*");
            // Which body sent this original: the phone files it only under that camera
            response.addHeader("X-Camera-Id", currentCameraId());
            response.addHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Camera-Id");
            return response;
        } else {
            byte[] jpeg = "thumb".equals(kind) ? photos.thumbnail(id)
                    : "micro".equals(kind) ? photos.micro(id)
                    : "small".equals(kind) ? photos.small(id)
                    : photos.preview(id);
            if (jpeg == null) {
                return notFound();
            }
            response = newFixedLengthResponse(Response.Status.OK, "image/jpeg",
                    new java.io.ByteArrayInputStream(jpeg), jpeg.length);
        }
        // A photo's content never changes for a given id
        response.addHeader("Cache-Control", "max-age=86400");
        response.addHeader("Access-Control-Allow-Origin", "*");
        return response;
    }

    /** {ids: [...]} -> {deleted: [...], failed: [...]}. */
    private JSONObject deletePhotos(org.json.JSONArray ids) throws JSONException {
        org.json.JSONArray deleted = new org.json.JSONArray();
        org.json.JSONArray failed = new org.json.JSONArray();
        for (int i = 0; i < ids.length(); i++) {
            long id = ids.getLong(i);
            (photos.delete(id) ? deleted : failed).put(id);
        }
        Logger.info("Deleted " + deleted.length() + " photos, " + failed.length() + " failed");
        return new JSONObject().put("deleted", deleted).put("failed", failed);
    }

    /**
     * A movie's thumbnail, or the movie itself with byte ranges, so a <video> plays and seeks it
     * while it streams instead of downloading it first.
     */
    private Response movie(long id, String kind, IHTTPSession session) throws java.io.IOException {
        java.io.File file = "thumb".equals(kind) ? movies.thumbnail(id) : movies.file(id);
        if (file == null) {
            return notFound();
        }
        Response response;
        if ("thumb".equals(kind)) {
            response = newFixedLengthResponse(Response.Status.OK, "image/jpeg",
                    new java.io.FileInputStream(file), file.length());
        } else {
            response = fileRange(file, "video/mp4", session.getHeaders().get("range"));
            response.addHeader("Content-Disposition", "inline; filename=\"" + file.getName() + "\"");
        }
        response.addHeader("Cache-Control", "max-age=86400");
        response.addHeader("Access-Control-Allow-Origin", "*");
        return response;
    }

    /** The whole file, or the one range of "bytes=start-[end]" (what browsers send). */
    private static Response fileRange(java.io.File file, String mime, String range) throws java.io.IOException {
        long length = file.length();
        long start = 0;
        long end = length - 1;
        boolean partial = false;
        if (range != null && range.startsWith("bytes=") && range.indexOf(',') < 0) {
            String spec = range.substring(6).trim();
            int dash = spec.indexOf('-');
            try {
                if (dash == 0) {
                    // Suffix: the last n bytes
                    start = Math.max(0, length - Long.parseLong(spec.substring(1)));
                } else if (dash > 0) {
                    start = Long.parseLong(spec.substring(0, dash));
                    if (dash < spec.length() - 1) {
                        end = Math.min(end, Long.parseLong(spec.substring(dash + 1)));
                    }
                }
                partial = true;
            } catch (NumberFormatException e) {
                partial = false;
            }
            if (partial && (start >= length || start > end)) {
                Response response = newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "");
                response.addHeader("Content-Range", "bytes */" + length);
                return response;
            }
        }
        java.io.FileInputStream in = new java.io.FileInputStream(file);
        if (!partial) {
            Response response = newFixedLengthResponse(Response.Status.OK, mime, in, length);
            response.addHeader("Accept-Ranges", "bytes");
            return response;
        }
        long skipped = 0;
        while (skipped < start) {
            long n = in.skip(start - skipped);
            if (n <= 0) {
                in.close();
                throw new java.io.IOException("Cannot seek " + file);
            }
            skipped += n;
        }
        Response response = newFixedLengthResponse(Response.Status.PARTIAL_CONTENT, mime, in, end - start + 1);
        response.addHeader("Accept-Ranges", "bytes");
        response.addHeader("Content-Range", "bytes " + start + "-" + end + "/" + length);
        return response;
    }

    /** Request body of a POST with a JSON (non-form) content type. */
    private static String body(IHTTPSession session) throws java.io.IOException, ResponseException {
        java.util.Map<String, String> files = new java.util.HashMap<String, String>();
        session.parseBody(files);
        String body = files.get("postData");
        return body == null ? "{}" : body;
    }

    private static Response notFound() {
        return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found");
    }

    private Response liveViewStream() {
        if (!liveView.isRunning()) {
            return unavailable();
        }
        Response response = newChunkedResponse(Response.Status.OK, MjpegStream.CONTENT_TYPE, new MjpegStream(liveView));
        response.addHeader("Cache-Control", "no-cache, no-store");
        response.addHeader("Access-Control-Allow-Origin", "*");
        return response;
    }

    private Response liveViewFrame() throws InterruptedException {
        if (!liveView.isRunning()) {
            return unavailable();
        }
        liveView.addClient();
        LiveView.Frame frame;
        try {
            frame = liveView.awaitFrame(0, 3000);
        } finally {
            liveView.removeClient();
        }
        if (frame == null) {
            return unavailable();
        }
        Response response = newFixedLengthResponse(Response.Status.OK, "image/jpeg",
                new java.io.ByteArrayInputStream(frame.jpeg), frame.jpeg.length);
        response.addHeader("Cache-Control", "no-cache, no-store");
        response.addHeader("Access-Control-Allow-Origin", "*");
        return response;
    }

    private static Response unavailable() {
        return newFixedLengthResponse(Response.Status.SERVICE_UNAVAILABLE, MIME_PLAINTEXT, "Live view not running");
    }

    private static JSONObject info() throws JSONException {
        DeviceInfo device = DeviceInfo.getInstance();
        JSONObject json = new JSONObject();
        json.put("app", "ilce-remote");
        json.put("appVersion", BuildConfig.VERSION_NAME);
        json.put("model", device.getModel());
        json.put("productCode", device.getProductCode());
        json.put("firmware", device.getFirmwareVersion());
        json.put("pmcaApi", device.getApiVersion());
        json.put("android", device.getAndroidVersion());
        String serial = serialNumber(device);
        if (serial != null) {
            json.put("serial", serial);
        }
        // Every A7II in access point mode is 192.168.122.1: the phone keeps each camera's photos
        // and marks apart by this id
        json.put("cameraId", currentCameraId());
        Integer offset = timeZoneOffsetMinutes();
        if (offset != null) {
            // Photo dates are the camera's wall clock as epoch ms; this makes them real instants
            json.put("tzOffsetMin", offset.intValue());
        }
        return json;
    }

    /** The body's serial number (model.serial.code), or null if this firmware doesn't say. */
    private static String serialNumber(DeviceInfo device) {
        try {
            String serial = device.getSerialNumber();
            if (serial == null) {
                return null;
            }
            serial = serial.trim();
            // "0000000", "unknown" and the like don't tell cameras apart
            if (serial.length() < 4 || serial.replace(serial.substring(0, 1), "").length() == 0
                    || "unknown".equalsIgnoreCase(serial)) {
                return null;
            }
            return serial;
        } catch (Throwable e) {
            return null;
        }
    }

    private static final java.io.File CAMERA_ID = new java.io.File(SettingsFile.MENU.getParentFile(), "CAMID.TXT");
    private static String randomId;
    private static volatile String currentId;

    /** This camera's id for the phone (worked out once: the body doesn't change while the app runs). */
    static String currentCameraId() {
        String id = currentId;
        if (id == null) {
            id = cameraId(serialNumber(DeviceInfo.getInstance()));
            currentId = id;
        }
        return id;
    }

    /** "sn<serial>", or a random id kept on the card when the serial can't be read. */
    private static synchronized String cameraId(String serial) {
        if (serial != null) {
            String clean = serial.replaceAll("[^A-Za-z0-9]", "");
            if (clean.length() > 0) {
                return "sn" + clean;
            }
        }
        if (randomId == null) {
            String saved = SettingsFile.read(CAMERA_ID);
            saved = saved == null ? "" : saved.trim();
            if (!saved.matches("id[0-9a-f]{12}")) {
                saved = "id" + Long.toHexString(new java.security.SecureRandom().nextLong() | (1L << 60)).substring(4);
                SettingsFile.write(CAMERA_ID, saved);
            }
            randomId = saved;
        }
        return randomId;
    }

    /** The camera's time zone (with summer time) in minutes east of UTC, or null if unknown. */
    private static Integer timeZoneOffsetMinutes() {
        try {
            java.util.Calendar now = com.github.ma1co.openmemories.framework.DateTime.getInstance().getCurrentTime();
            return Integer.valueOf((now.get(java.util.Calendar.ZONE_OFFSET) + now.get(java.util.Calendar.DST_OFFSET)) / 60000);
        } catch (Throwable e) {
            return null;
        }
    }

    /**
     * A write (anything but GET/HEAD/OPTIONS) whose Origin is not this server. Browsers always send
     * Origin on a cross-site POST; the camera's own web app sends its own origin, and native clients
     * (the phone app, curl) send none, so both keep working.
     */
    private static boolean isCrossSiteWrite(IHTTPSession session) {
        Method m = session.getMethod();
        if (m == Method.GET || m == Method.HEAD || m == Method.OPTIONS) {
            return false;
        }
        String origin = session.getHeaders().get("origin");
        if (origin == null || origin.length() == 0) {
            return false;
        }
        String host = session.getHeaders().get("host");
        // The camera is always reached by IP (192.168.122.1 in AP mode, the router's lease in station
        // mode). A host name here means DNS rebinding: an attacker's domain pointed at the camera,
        // where Origin and Host would match.
        return host == null || !host.matches("\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?")
                || !origin.equalsIgnoreCase("http://" + host);
    }

    private static Response json(JSONObject json) {
        Response response = newFixedLengthResponse(Response.Status.OK, "application/json", json.toString());
        response.addHeader("Access-Control-Allow-Origin", "*");
        return response;
    }
}
