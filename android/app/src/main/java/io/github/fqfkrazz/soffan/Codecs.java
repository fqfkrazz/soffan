package io.github.fqfkrazz.soffan;

import android.content.Context;
import android.media.MediaCodecInfo;
import android.media.MediaCodecInfo.CodecCapabilities;
import android.media.MediaCodecInfo.CodecProfileLevel;
import android.media.MediaCodecList;
import android.os.Build;

import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.audio.AudioCapabilities;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;

/** What this TV, and the sound system it is connected to, can play. The names are those that Jellyfin uses. */
final class Codecs {
    private static final Map<String, String> VIDEO = Map.of(
        "video/avc", "h264", "video/hevc", "hevc", "video/x-vnd.on2.vp8", "vp8", "video/x-vnd.on2.vp9", "vp9",
        "video/av01", "av1", "video/mpeg2", "mpeg2video", "video/mp4v-es", "mpeg4", "video/wvc1", "vc1", "video/dolby-vision", "dovi");
    private static final Map<String, String> AUDIO = Map.of(
        "audio/ac3", "ac3", "audio/eac3", "eac3", "audio/vnd.dts", "dts", "audio/true-hd", "truehd", "audio/alac", "alac");
    // The player has these itself, or every Android has them.
    private static final String[] SURE = {"aac", "mp3", "mp2", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le"};

    private Codecs() { }

    /** { video, big, audio, tenBits }, where big has those that manage 3840 by 2160 and tenBits tells about HEVC. */
    @OptIn(markerClass = UnstableApi.class)
    static JSONObject describe(Context context) throws JSONException {
        TreeSet<String> video = new TreeSet<>();
        TreeSet<String> big = new TreeSet<>();
        TreeSet<String> audio = new TreeSet<>(Arrays.asList(SURE));
        boolean tenBits = false;

        for (MediaCodecInfo codec : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (codec.isEncoder()) continue;
            for (String type : codec.getSupportedTypes()) {
                String sound = AUDIO.get(type.toLowerCase(Locale.ROOT));
                String picture = VIDEO.get(type.toLowerCase(Locale.ROOT));
                if (sound != null) audio.add(sound);
                if (picture == null) continue;
                // Android has a slow one of its own for most of them. It is good enough for the old and small ones only.
                boolean slow = Build.VERSION.SDK_INT >= 29 ? codec.isSoftwareOnly() : codec.getName().startsWith("OMX.google.");
                if (slow && !picture.equals("h264") && !picture.equals("vp8") && !picture.equals("vp9") && !picture.equals("mpeg4")) continue;
                video.add(picture);
                if (slow) continue;
                try {
                    CodecCapabilities can = codec.getCapabilitiesForType(type);
                    if (can.getVideoCapabilities() != null && can.getVideoCapabilities().isSizeSupported(3840, 2160)) big.add(picture);
                    if (picture.equals("hevc")) {
                        for (CodecProfileLevel level : can.profileLevels) tenBits |= level.profile == CodecProfileLevel.HEVCProfileMain10;
                    }
                } catch (IllegalArgumentException e) { /* says that it can, but not what */ }
            }
        }

        // Sound that goes to a receiver or a sound bar as it is.
        AudioCapabilities out = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null);
        if (out.supportsEncoding(C.ENCODING_AC3)) audio.add("ac3");
        if (out.supportsEncoding(C.ENCODING_E_AC3)) audio.add("eac3");
        if (out.supportsEncoding(C.ENCODING_DTS)) audio.add("dts");
        if (out.supportsEncoding(C.ENCODING_DOLBY_TRUEHD)) audio.add("truehd");

        return new JSONObject().put("video", new JSONArray(video)).put("big", new JSONArray(big))
            .put("audio", new JSONArray(audio)).put("tenBits", tenBits);
    }
}
