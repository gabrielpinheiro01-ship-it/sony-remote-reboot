package dev.oein.ilceremote;

import android.annotation.SuppressLint;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.text.format.Formatter;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * The Wi-Fi networks saved in the camera, for /api/wifi. A network can be added from the phone
 * (the iPhone's Personal Hotspot, say) and one can be preferred: it gets the highest priority, so
 * the camera joins it whenever it is in range and falls back to the others when it isn't. The
 * camera's own wpa_supplicant does the choosing; nothing here scans.
 */
// getConfiguredNetworks() needs ACCESS_FINE_LOCATION only from Android 10 (API 29); on the
// camera's Android 2.3/4.1 ACCESS_WIFI_STATE, which the manifest declares, is enough.
@SuppressLint("MissingPermission")
final class WifiNetworks {
    private final WifiManager wifi;

    WifiNetworks(WifiManager wifi) {
        this.wifi = wifi;
    }

    synchronized JSONObject state() throws JSONException {
        JSONObject result = new JSONObject();
        WifiInfo info = wifi.getConnectionInfo();
        String current = info != null ? unquote(info.getSSID()) : null;
        result.put("current", current == null ? "" : current);
        @SuppressWarnings("deprecation")
        String ip = info != null && info.getIpAddress() != 0 ? Formatter.formatIpAddress(info.getIpAddress()) : "";
        result.put("ip", ip);
        JSONArray list = new JSONArray();
        List<WifiConfiguration> saved = wifi.getConfiguredNetworks();
        int top = topPriority(saved);
        String preferred = "";
        if (saved != null) {
            for (WifiConfiguration c : saved) {
                String ssid = unquote(c.SSID);
                if (ssid == null) {
                    continue;
                }
                JSONObject n = new JSONObject();
                n.put("ssid", ssid);
                n.put("priority", c.priority);
                n.put("connected", ssid.equals(current));
                list.put(n);
                // Preferred: the one strictly above all others
                if (c.priority == top && top > 0 && countAt(saved, top) == 1) {
                    preferred = ssid;
                }
            }
        }
        result.put("networks", list);
        result.put("preferred", preferred);
        return result;
    }

    /** Saves a WPA/WPA2 network (or updates its password) and makes it the preferred one. */
    synchronized JSONObject add(String ssid, String password) throws JSONException {
        ssid = ssid == null ? "" : ssid.trim();
        if (ssid.length() == 0) {
            throw new IllegalArgumentException("Nome da rede vazio");
        }
        if (password == null || password.length() < 8 || password.length() > 63) {
            throw new IllegalArgumentException("A senha do Wi-Fi tem de 8 a 63 caracteres");
        }
        // Both go quoted into wpa_supplicant's config: a line break or control character there
        // could add settings of its own. WPA passphrases are printable ASCII; SSIDs are <= 32 bytes.
        if (hasControlChar(ssid) || utf8Length(ssid) > 32) {
            throw new IllegalArgumentException("Nome da rede inválido (até 32 bytes, sem caracteres de controle)");
        }
        for (int i = 0; i < password.length(); i++) {
            char ch = password.charAt(i);
            if (ch < 0x20 || ch > 0x7e) {
                throw new IllegalArgumentException("A senha do Wi-Fi só aceita letras, números e símbolos comuns (ASCII)");
            }
        }
        WifiConfiguration existing = find(ssid);
        WifiConfiguration c = existing != null ? existing : new WifiConfiguration();
        c.SSID = quote(ssid);
        c.preSharedKey = quote(password);
        c.allowedKeyManagement.clear();
        c.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.WPA_PSK);
        c.status = WifiConfiguration.Status.ENABLED;
        c.priority = topPriority(wifi.getConfiguredNetworks()) + 1;
        int id = existing != null ? wifi.updateNetwork(c) : wifi.addNetwork(c);
        if (id < 0) {
            throw new IllegalStateException("A câmera recusou a rede");
        }
        // Enabled without disconnecting from the network the phone is using right now
        wifi.enableNetwork(id, false);
        save();
        Logger.info("Wi-Fi saved: " + ssid + " (id " + id + ", priority " + c.priority + ")");
        return state();
    }

    /** Puts a saved network above all others. */
    synchronized JSONObject prefer(String ssid) throws JSONException {
        WifiConfiguration c = find(ssid);
        if (c == null) {
            throw new IllegalArgumentException("Rede não encontrada: " + ssid);
        }
        c.priority = topPriority(wifi.getConfiguredNetworks()) + 1;
        if (wifi.updateNetwork(c) < 0) {
            throw new IllegalStateException("A câmera recusou a mudança");
        }
        wifi.enableNetwork(c.networkId, false);
        save();
        Logger.info("Wi-Fi preferred: " + ssid + " (priority " + c.priority + ")");
        return state();
    }

    /** Forgets a saved network, but never the one the phone is talking to right now. */
    synchronized JSONObject forget(String ssid) throws JSONException {
        WifiConfiguration c = find(ssid);
        if (c == null) {
            return state();
        }
        WifiInfo info = wifi.getConnectionInfo();
        if (info != null && c.networkId == info.getNetworkId()) {
            throw new IllegalStateException("Esta é a rede em uso agora; conecte por outra para esquecê-la");
        }
        wifi.removeNetwork(c.networkId);
        save();
        return state();
    }

    private void save() {
        if (!wifi.saveConfiguration()) {
            Logger.info("Wi-Fi saveConfiguration returned false");
        }
    }

    private WifiConfiguration find(String ssid) {
        List<WifiConfiguration> saved = wifi.getConfiguredNetworks();
        if (saved == null || ssid == null) {
            return null;
        }
        for (WifiConfiguration c : saved) {
            if (ssid.equals(unquote(c.SSID))) {
                return c;
            }
        }
        return null;
    }

    private static int topPriority(List<WifiConfiguration> saved) {
        int top = 0;
        if (saved != null) {
            for (WifiConfiguration c : saved) {
                top = Math.max(top, c.priority);
            }
        }
        return top;
    }

    private static int countAt(List<WifiConfiguration> saved, int priority) {
        int n = 0;
        for (WifiConfiguration c : saved) {
            if (c.priority == priority) {
                n++;
            }
        }
        return n;
    }

    private static boolean hasControlChar(String s) {
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch < 0x20 || ch == 0x7f) {
                return true;
            }
        }
        return false;
    }

    private static int utf8Length(String s) {
        try {
            return s.getBytes("UTF-8").length;
        } catch (java.io.UnsupportedEncodingException e) {
            return s.length();
        }
    }

    private static String quote(String s) {
        return "\"" + s + "\"";
    }

    private static String unquote(String s) {
        if (s == null || "<unknown ssid>".equals(s) || "0x".equals(s)) {
            return null;
        }
        return s.length() >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.substring(1, s.length() - 1) : s;
    }
}
