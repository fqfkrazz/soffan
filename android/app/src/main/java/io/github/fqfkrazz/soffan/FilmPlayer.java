package io.github.fqfkrazz.soffan;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.SurfaceView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.SeekParameters;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.function.Consumer;

/**
 * Plays the film behind the page. The page decides everything and has the controls and the subtitles (app/js/video.js).
 * Every message has the number of the film it is about, so that a late one cannot be taken for the next film.
 */
@OptIn(markerClass = UnstableApi.class)
final class FilmPlayer implements Player.Listener {
    private static final int TELL_EVERY = 250;

    private final ExoPlayer player;
    private final FrameLayout root;
    private final SurfaceView surface;
    private final Consumer<JSONObject> out;
    private final Handler main = new Handler(Looper.getMainLooper());
    private int load; // the number of the film, 0 when there is none
    private boolean ready;
    private boolean seeking;
    private VideoSize shape = VideoSize.UNKNOWN;

    private final Runnable tell = new Runnable() {
        @Override
        public void run() {
            state();
            main.postDelayed(this, TELL_EVERY);
        }
    };

    FilmPlayer(Context context, FrameLayout root, SurfaceView surface, Consumer<JSONObject> out) {
        this.root = root;
        this.surface = surface;
        this.out = out;
        player = new ExoPlayer.Builder(context, new DefaultRenderersFactory(context).setEnableDecoderFallback(true))
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setSeekParameters(SeekParameters.CLOSEST_SYNC)
            .build();
        // The page shows the subtitles itself.
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        player.setVideoSurfaceView(surface);
        player.addListener(this);
        // A phone can be turned while the film goes on.
        root.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop) main.post(this::fit);
        });
    }

    void receive(JSONObject message) throws JSONException {
        switch (message.getString("do")) {
            case "load":
                open(message.getInt("load"), message.getString("url"), message.getLong("at"));
                break;
            case "play":
                player.play();
                break;
            case "pause":
                player.pause();
                break;
            case "seek":
                seeking = true;
                player.seekTo(message.getLong("to"));
                if (player.getPlaybackState() == Player.STATE_READY) seeked();
                break;
            case "audio":
                chooseAudio(message.getInt("number"));
                break;
            case "stop":
                stop();
                break;
            default: // from a newer page, which cannot be
        }
    }

    private void open(int number, String url, long at) {
        stop();
        load = number;
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO).build());
        player.setMediaItem(MediaItem.fromUri(url), at);
        player.prepare();
        player.play();
        main.postDelayed(tell, TELL_EVERY);
    }

    void pause() {
        player.pause();
    }

    void stop() {
        main.removeCallbacks(tell);
        load = 0;
        ready = false;
        seeking = false;
        player.stop();
        player.clearMediaItems();
        root.setKeepScreenOn(false);
    }

    void release() {
        stop();
        player.release();
    }

    /** number counts the audio tracks of the file from 0. */
    private void chooseAudio(int number) {
        int at = 0;
        for (Tracks.Group group : player.getCurrentTracks().getGroups()) {
            if (group.getType() != C.TRACK_TYPE_AUDIO || at++ != number) continue;
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setOverrideForType(new TrackSelectionOverride(group.getMediaTrackGroup(), 0)).build());
        }
    }

    /* ---------- what the page gets to know ---------- */

    private JSONObject message(String name) throws JSONException {
        return new JSONObject().put("event", "player").put("load", load).put("name", name);
    }
    private void send(String name) {
        try {
            if (load != 0) out.accept(message(name));
        } catch (JSONException e) { /* cannot happen */ }
    }

    private void state() {
        if (load == 0) return;
        try {
            long duration = player.getDuration();
            out.accept(message("state").put("position", player.getCurrentPosition()).put("duration", duration == C.TIME_UNSET ? 0 : duration)
                .put("paused", !player.getPlayWhenReady()).put("moving", player.isPlaying()).put("now", now()));
        } catch (JSONException e) { /* cannot happen */ }
    }

    private JSONArray now() throws JSONException {
        JSONArray all = new JSONArray();
        Format video = player.getVideoFormat();
        Format audio = player.getAudioFormat();
        if (video != null) all.put(describe(video, "VIDEO").put("width", video.width).put("height", video.height));
        if (audio != null) all.put(describe(audio, "AUDIO").put("channels", audio.channelCount));
        return all;
    }
    private static JSONObject describe(Format format, String type) throws JSONException {
        return new JSONObject().put("type", type).put("codec", String.valueOf(format.sampleMimeType)).put("rate", Math.max(0, format.bitrate));
    }

    private void fail(String code) {
        try {
            if (load != 0) out.accept(message("error").put("code", code));
        } catch (JSONException e) { /* cannot happen */ }
    }

    private void seeked() {
        seeking = false;
        state();
        send("seeked");
    }

    @Override
    public void onPlaybackStateChanged(int now) {
        if (now == Player.STATE_BUFFERING) send("buffering");
        if (now == Player.STATE_ENDED) {
            if (seeking) seeked();
            send("ended");
        }
        if (now != Player.STATE_READY) return;
        state();
        send(ready ? "playing" : "ready");
        ready = true;
        if (seeking) seeked();
    }

    /** A track it cannot play is left out without a word. Then it is better to let Jellyfin convert the film. */
    @Override
    public void onTracksChanged(@NonNull Tracks tracks) {
        for (int type : new int[] {C.TRACK_TYPE_VIDEO, C.TRACK_TYPE_AUDIO}) {
            if (tracks.containsType(type) && !tracks.isTypeSelected(type)) {
                fail(type == C.TRACK_TYPE_VIDEO ? "VIDEO_FORMAT" : "AUDIO_FORMAT");
                return;
            }
        }
    }

    @Override
    public void onPlayerError(@NonNull PlaybackException error) {
        fail(error.getErrorCodeName());
    }

    @Override
    public void onIsPlayingChanged(boolean playing) {
        root.setKeepScreenOn(playing);
        state();
    }

    @Override
    public void onVideoSizeChanged(@NonNull VideoSize size) {
        shape = size;
        fit();
    }

    /** As large as there is room for, in the shape of the film. */
    private void fit() {
        if (shape.width == 0 || shape.height == 0 || root.getWidth() == 0) return;
        float ratio = shape.width * shape.pixelWidthHeightRatio / shape.height;
        int width = root.getWidth();
        int height = Math.round(width / ratio);
        if (height > root.getHeight()) {
            height = root.getHeight();
            width = Math.round(height * ratio);
        }
        surface.setLayoutParams(new FrameLayout.LayoutParams(width, height, Gravity.CENTER));
    }
}
