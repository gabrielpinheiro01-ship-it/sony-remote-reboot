package dev.oein.ilceremote;

import com.sony.scalar.sysutil.ScalarInput;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The camera's own buttons as remote controls for the phone app, and what they left for it.
 * C1 marks the latest photo as a highlight; C2 asks the phone to turn "Receber fotos novas" on or
 * off; Fn asks it to switch the Corrida/Casamento profile. The phone polls /api/remote and acts on
 * events newer than the last one it saw. Every key press is also kept in a short log (/api/keys)
 * so we can see which buttons this firmware hands to the app at all.
 * Shared between the UI thread and the HTTP server's threads: everything is synchronized.
 */
final class RemoteButtons {
    private static final File HIGHLIGHTS = new File(SettingsFile.MENU.getParentFile(), "HIGHLT.JSN");
    private static final int MAX_KEYS = 40;
    private static final int MAX_EVENTS = 50;

    private static final List<JSONObject> keys = new ArrayList<JSONObject>();
    private static final List<JSONObject> events = new ArrayList<JSONObject>();
    private static final Set<String> highlights = new LinkedHashSet<String>();
    private static int nextEvent = 1;
    private static boolean loaded;
    private static Map<Integer, String> names;

    private static String flash = "";
    private static long flashUntil;

    private RemoteButtons() {}

    // --- key log --------------------------------------------------------------------------------

    static synchronized void logKey(int scanCode, String what) {
        try {
            JSONObject k = new JSONObject();
            k.put("scan", scanCode);
            k.put("name", keyName(scanCode));
            k.put("what", what);
            k.put("t", System.currentTimeMillis());
            keys.add(k);
            while (keys.size() > MAX_KEYS) {
                keys.remove(0);
            }
        } catch (JSONException e) {
            // never worth failing a key press over
        }
    }

    static synchronized JSONObject keyLog() throws JSONException {
        JSONArray list = new JSONArray();
        for (int i = keys.size() - 1; i >= 0; i--) {
            list.put(keys.get(i));
        }
        return new JSONObject().put("keys", list);
    }

    /** ISV_KEY_CUSTOM1 and so on, read off the Sony class itself. */
    private static String keyName(int scanCode) {
        if (names == null) {
            names = new HashMap<Integer, String>();
            for (Field f : ScalarInput.class.getFields()) {
                if (Modifier.isStatic(f.getModifiers()) && f.getType() == int.class
                        && (f.getName().startsWith("ISV_KEY_") || f.getName().startsWith("ISV_DIAL_"))) {
                    try {
                        Integer value = f.getInt(null);
                        if (!names.containsKey(value)) {
                            names.put(value, f.getName());
                        }
                    } catch (IllegalAccessException e) {
                        // skip
                    }
                }
            }
        }
        String name = names.get(scanCode);
        return name != null ? name : "?";
    }

    // --- actions ----------------------------------------------------------------------------------

    /** C1: the latest photo on the card becomes a highlight (or stops being one). */
    static synchronized String highlightLatest(PhotoLibrary photos) {
        load();
        try {
            JSONArray items = photos.list(0, 1).optJSONArray("items");
            JSONObject latest = items != null && items.length() > 0 ? items.getJSONObject(0) : null;
            if (latest == null) {
                return "Sem fotos no cartão";
            }
            String key = latest.optString("key") + "@" + latest.optLong("date");
            String label = "DSC0" + pad(latest.optInt("file"));
            boolean on = toggleHighlight(key);
            return on ? "★ Destaque: " + label : "Destaque removido: " + label;
        } catch (Exception e) {
            Logger.error("Highlight failed", e);
            return "Falha ao marcar destaque";
        }
    }

    static synchronized boolean toggleHighlight(String key) {
        load();
        boolean on;
        if (highlights.contains(key)) {
            highlights.remove(key);
            on = false;
        } else {
            highlights.add(key);
            on = true;
        }
        save();
        addEvent(on ? "highlight" : "unhighlight", key);
        return on;
    }

    /** C2 / Fn: a request the phone carries out (it owns those settings). */
    static synchronized void request(String type) {
        addEvent(type, null);
    }

    private static void addEvent(String type, String key) {
        try {
            JSONObject e = new JSONObject();
            e.put("id", nextEvent++);
            e.put("type", type);
            if (key != null) {
                e.put("key", key);
            }
            e.put("t", System.currentTimeMillis());
            events.add(e);
            while (events.size() > MAX_EVENTS) {
                events.remove(0);
            }
        } catch (JSONException e) {
            // ignore
        }
    }

    static synchronized JSONObject state() throws JSONException {
        load();
        JSONObject result = new JSONObject();
        JSONArray h = new JSONArray();
        for (String key : highlights) {
            h.put(key);
        }
        result.put("highlights", h);
        JSONArray list = new JSONArray();
        for (JSONObject e : events) {
            list.put(e);
        }
        result.put("events", list);
        // A restart of the app numbers events from 1 again: the phone notices by this
        result.put("boot", BOOT);
        return result;
    }

    private static final long BOOT = System.currentTimeMillis();

    // --- a short message on the camera's screen ---------------------------------------------------

    static synchronized void flash(String text) {
        flash = text;
        flashUntil = System.currentTimeMillis() + 2500;
    }

    static synchronized String currentFlash() {
        return System.currentTimeMillis() < flashUntil ? flash : "";
    }

    // --- persistence ------------------------------------------------------------------------------

    private static void load() {
        if (loaded) {
            return;
        }
        loaded = true;
        String text = SettingsFile.read(HIGHLIGHTS);
        if (text == null) {
            return;
        }
        try {
            JSONArray list = new JSONObject(text).optJSONArray("highlights");
            for (int i = 0; list != null && i < list.length(); i++) {
                highlights.add(list.getString(i));
            }
        } catch (JSONException e) {
            Logger.error("Reading highlights failed", e);
        }
    }

    private static void save() {
        try {
            JSONArray list = new JSONArray();
            for (String key : highlights) {
                list.put(key);
            }
            SettingsFile.write(HIGHLIGHTS, new JSONObject().put("highlights", list).toString());
        } catch (JSONException e) {
            Logger.error("Saving highlights failed", e);
        }
    }

    private static String pad(int n) {
        String s = "000" + n;
        return s.substring(s.length() - 4);
    }
}
