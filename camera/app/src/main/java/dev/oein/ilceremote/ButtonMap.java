package dev.oein.ilceremote;

import com.sony.scalar.sysutil.ScalarInput;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * What each assignable camera button does inside the app, chosen in the phone's Ajustes. The
 * camera's own Custom Key assignments can't be read from an app (and the camera hands the keys to
 * the app while it runs), so the user picks them again here. Saved on the card as KEYMAP.JSN.
 * C3 is not offered: on the A7II it is the Delete key, which leaves the app.
 */
final class ButtonMap {
    private static final File FILE = new File(SettingsFile.MENU.getParentFile(), "KEYMAP.JSN");

    /** Button id, label, scan code, default action. */
    private static final Object[][] KEYS = {
            { "c1", "C1", ScalarInput.ISV_KEY_CUSTOM1, "highlight" },
            { "c2", "C2", ScalarInput.ISV_KEY_CUSTOM2, "receive" },
            { "fn", "Fn", ScalarInput.ISV_KEY_FN, "profile" },
            { "ael", "AEL", 532 /* ISV_KEY_AEL */, "none" },
            { "play", "Play", ScalarInput.ISV_KEY_PLAY, "afmf" },
    };

    /** Action id and label. */
    static final String[][] ACTIONS = {
            { "highlight", "Marcar destaque (★) na última foto" },
            { "receive", "iPhone: ligar/desligar Receber fotos" },
            { "profile", "iPhone: trocar Corrida/Casamento" },
            { "iso", "ISO" },
            { "wb", "Balanço de branco" },
            { "focus", "Modo de foco" },
            { "drive", "Modo de disparo" },
            { "afmf", "Alternar AF/MF" },
            { "magnify", "Ampliar foco" },
            { "none", "Nada" },
    };

    private static Map<String, String> map;

    private ButtonMap() {}

    /** The action for a scan code, or null when the key is not an assignable one. */
    static synchronized String actionFor(int scanCode) {
        load();
        for (Object[] k : KEYS) {
            if ((Integer) k[2] == scanCode) {
                return map.get(k[0]);
            }
        }
        return null;
    }

    static synchronized JSONObject state() throws JSONException {
        load();
        JSONArray keys = new JSONArray();
        for (Object[] k : KEYS) {
            keys.put(new JSONObject().put("id", k[0]).put("label", k[1]).put("action", map.get(k[0])));
        }
        JSONArray actions = new JSONArray();
        for (String[] a : ACTIONS) {
            actions.put(new JSONObject().put("id", a[0]).put("label", a[1]));
        }
        return new JSONObject().put("keys", keys).put("actions", actions);
    }

    static synchronized JSONObject set(String key, String action) throws JSONException {
        load();
        if (!map.containsKey(key)) {
            throw new IllegalArgumentException("Botão desconhecido: " + key);
        }
        if (labelOf(action) == null) {
            throw new IllegalArgumentException("Função desconhecida: " + action);
        }
        map.put(key, action);
        JSONObject saved = new JSONObject();
        for (Map.Entry<String, String> e : map.entrySet()) {
            saved.put(e.getKey(), e.getValue());
        }
        SettingsFile.write(FILE, saved.toString());
        return state();
    }

    static String labelOf(String action) {
        for (String[] a : ACTIONS) {
            if (a[0].equals(action)) {
                return a[1];
            }
        }
        return null;
    }

    private static void load() {
        if (map != null) {
            return;
        }
        map = new LinkedHashMap<String, String>();
        for (Object[] k : KEYS) {
            map.put((String) k[0], (String) k[3]);
        }
        String text = SettingsFile.read(FILE);
        if (text == null) {
            return;
        }
        try {
            JSONObject saved = new JSONObject(text);
            for (Object[] k : KEYS) {
                String action = saved.optString((String) k[0], null);
                if (action != null && labelOf(action) != null) {
                    map.put((String) k[0], action);
                }
            }
        } catch (JSONException e) {
            Logger.error("Reading button map failed", e);
        }
    }
}
