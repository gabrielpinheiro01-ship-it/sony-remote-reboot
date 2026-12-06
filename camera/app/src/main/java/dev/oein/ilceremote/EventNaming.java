package dev.oein.ilceremote;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * The current event, so downloaded photos are named {@code YYYY-MM-DD_name_0001.jpg}.
 *
 * The sequence comes from the camera's own DCF file number (DSC00767 -> 767), counted from the first
 * photo of the event, so a photo keeps its name whichever device downloads it and in whatever order.
 * Deleted photos leave gaps instead of renumbering the rest.
 */
final class EventNaming {
    static final File FILE = new File(SettingsFile.LAST_SETTINGS.getParentFile(), "EVENTSET.JSN");

    private final PhotoLibrary photos;
    private String name = "";
    /** DCF file number of the event's first photo; -1 until known (the card was empty when it began). */
    private int startFile = -1;

    EventNaming(PhotoLibrary photos) {
        this.photos = photos;
        String saved = SettingsFile.read(FILE);
        if (saved != null) {
            try {
                JSONObject json = new JSONObject(saved);
                name = json.optString("name", "");
                startFile = json.optInt("startFile", -1);
            } catch (JSONException e) {
                Logger.error("Reading the event failed", e);
            }
        }
    }

    synchronized JSONObject state() throws JSONException {
        return new JSONObject().put("name", name).put("startFile", startFile)
                .put("example", name.length() == 0 ? "" : fileName(nextFileNumber(), System.currentTimeMillis(), "JPG"));
    }

    /** Starts an event: the next photo taken is number 0001. An empty name turns naming off. */
    synchronized JSONObject start(String newName) throws JSONException {
        name = slug(newName == null ? "" : newName);
        startFile = name.length() == 0 ? -1 : nextFileNumber();
        save();
        Logger.info("Event \"" + name + "\" from file " + startFile);
        return state();
    }

    /** The download name for a photo file, or the camera's own name when no event is set. */
    synchronized String downloadName(File file) {
        int number = dcfNumber(file.getName());
        if (name.length() == 0 || number < 0) {
            return file.getName();
        }
        if (startFile < 0) {
            startFile = oldestFileNumber();
            if (startFile >= 0) {
                save();
            }
        }
        String extension = file.getName().substring(file.getName().lastIndexOf('.') + 1);
        // The card is mounted as UTC, so its timestamps already are the camera's wall-clock time
        return fileName(number, file.lastModified(), extension);
    }

    private String fileName(int number, long dateMs, String extension) {
        int sequence = startFile < 0 ? 1 : ((number - startFile + 10000) % 10000) + 1;
        SimpleDateFormat day = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        day.setTimeZone(TimeZone.getTimeZone("UTC"));
        return day.format(new Date(dateMs)) + "_" + name + "_" + String.format(Locale.US, "%04d", sequence)
                + "." + extension.toLowerCase(Locale.US);
    }

    /** The number the next photo will get: one past the newest on the card, or unknown (-1). */
    private int nextFileNumber() {
        try {
            JSONObject newest = photos.list(0, 1);
            if (newest.getJSONArray("items").length() == 0) {
                return -1;
            }
            int last = newest.getJSONArray("items").getJSONObject(0).getInt("file");
            return last >= 9999 ? 1 : last + 1;
        } catch (Exception e) {
            Logger.error("Reading the newest photo failed", e);
            return -1;
        }
    }

    /** The oldest photo on the card, for an event that began on an empty card. */
    private int oldestFileNumber() {
        try {
            int total = photos.list(0, 1).getInt("total");
            if (total == 0) {
                return -1;
            }
            return photos.list(total - 1, 1).getJSONArray("items").getJSONObject(0).getInt("file");
        } catch (Exception e) {
            Logger.error("Reading the oldest photo failed", e);
            return -1;
        }
    }

    private void save() {
        try {
            SettingsFile.write(FILE, new JSONObject().put("name", name).put("startFile", startFile).toString());
        } catch (JSONException e) {
            Logger.error("Saving the event failed", e);
        }
    }

    /** "DSC00767.JPG" -> 767; -1 if the name has no number. */
    static int dcfNumber(String fileName) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d{4})\\.[A-Za-z]+$").matcher(fileName);
        return m.find() ? Integer.parseInt(m.group(1)) : -1;
    }

    /** "Corrida São Paulo!" -> "corrida-sao-paulo": safe in file names and HTTP headers. */
    static String slug(String text) {
        String plain = Normalizer.normalize(text.trim(), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        String slug = plain.toLowerCase(Locale.US).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
        return slug.length() > 40 ? slug.substring(0, 40) : slug;
    }
}
