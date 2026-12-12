package com.codewithhira.hiraai;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.os.Bundle;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import android.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private LinearLayout messageList;
    private ScrollView messageScroll;
    private EditText messageInput;
    private Button sendButton;
    private Button attachImageButton;
    private TextView imageStatus;
    private LinearLayout imagePreviewList;
    private final List<JSONObject> selectedImageAttachments = new ArrayList<>();
    private static final int IMAGE_PICKER_REQUEST = 4201;
    private static final int MAX_IMAGE_BYTES = 500 * 1024;
    private final JSONArray history = new JSONArray();
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        messageList = findViewById(R.id.message_list);
        messageScroll = findViewById(R.id.message_scroll);
        messageInput = findViewById(R.id.message_input);
        sendButton = findViewById(R.id.send_button);
        attachImageButton = findViewById(R.id.attach_image_button);
        imageStatus = findViewById(R.id.image_status);
        imagePreviewList = findViewById(R.id.image_preview_list);

        addBubble("HIRA AI", "Welcome! I'm your AI assistant. Send a message to get started.", false);
        sendButton.setOnClickListener(v -> sendMessage());
        attachImageButton.setOnClickListener(v -> openImagePicker());
        messageInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                sendMessage();
                return true;
            }
            return false;
        });
    }

    private void appendHistory(String role, String content) {
        try {
            history.put(new JSONObject().put("role", role).put("content", content));
            while (history.length() > 20) history.remove(0);
        } catch (org.json.JSONException ignored) {
            Toast.makeText(this, "Could not prepare chat message.", Toast.LENGTH_SHORT).show();
        }
    }

    private void sendMessage() {
        String text = messageInput.getText().toString().trim();
        if ((text.isEmpty() && selectedImageAttachments.isEmpty()) || !sendButton.isEnabled()) return;

        if (BuildConfig.API_BASE_URL.trim().isEmpty()) {
            Toast.makeText(this, "Backend URL is not configured yet.", Toast.LENGTH_LONG).show();
            return;
        }

        addBubble("YOU", text.isEmpty() ? "[Image attachment]" : text, true);
        messageInput.setText("");
        appendHistory("user", text.isEmpty() ? "Please analyze the attached image(s)." : text);

        sendButton.setEnabled(false);
        attachImageButton.setEnabled(false);
        sendButton.setText("...");
        TextView waiting = addBubble("HIRA AI", "Thinking…", false);

        networkExecutor.execute(() -> {
            String answer;
            try {
                answer = requestReply();
            } catch (Exception e) {
                String detail = e.getMessage();
                answer = (detail == null || detail.trim().isEmpty())
                        ? "Connection error. Check your internet and backend URL."
                        : "Error: " + detail;
                if (history.length() > 0) history.remove(history.length() - 1);
            }
            final String result = answer;
            runOnUiThread(() -> {
                waiting.setText("HIRA AI\n" + result);
                if (!result.startsWith("Error:")) {
                    appendHistory("assistant", result);
                    selectedImageAttachments.clear();
                    renderImageStatus();
                }
                sendButton.setEnabled(true);
                attachImageButton.setEnabled(true);
                sendButton.setText("Send");
                messageInput.requestFocus();
                scrollToBottom();
            });
        });
    }


    private void openImagePicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/jpeg", "image/png", "image/webp"});
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(intent, IMAGE_PICKER_REQUEST);
        } catch (Exception error) {
            Toast.makeText(this, "Image picker is unavailable on this device.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != IMAGE_PICKER_REQUEST || resultCode != RESULT_OK || data == null) return;
        ArrayList<Uri> picked = new ArrayList<>();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) picked.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) picked.add(data.getData());
        if (picked.isEmpty()) return;
        if (selectedImageAttachments.size() + picked.size() > 3) {
            Toast.makeText(this, "Maximum 3 images per message.", Toast.LENGTH_LONG).show();
            return;
        }
        int existingBytes = 0;
        for (JSONObject image : selectedImageAttachments) existingBytes += (int) (image.optString("data").length() * 0.75);
        for (Uri uri : picked) {
            try {
                String mime = getContentResolver().getType(uri);
                if (!"image/jpeg".equals(mime) && !"image/png".equals(mime) && !"image/webp".equals(mime)) {
                    Toast.makeText(this, "Only JPEG, PNG and WebP images are supported.", Toast.LENGTH_LONG).show();
                    continue;
                }
                byte[] bytes;
                try (InputStream input = getContentResolver().openInputStream(uri);
                     ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    if (input == null) throw new java.io.IOException("Could not open selected image.");
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (output.size() + count > MAX_IMAGE_BYTES) throw new java.io.IOException("Image attachments exceed 500 KB total.");
                        output.write(buffer, 0, count);
                    }
                    bytes = output.toByteArray();
                }
                if (bytes.length == 0 || existingBytes + bytes.length > MAX_IMAGE_BYTES) {
                    Toast.makeText(this, "All images together must be no larger than 500 KB.", Toast.LENGTH_LONG).show();
                    break;
                }
                JSONObject attachment = new JSONObject().put("mimeType", mime).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
                selectedImageAttachments.add(attachment);
                existingBytes += bytes.length;
            } catch (Exception error) {
                Toast.makeText(this, error.getMessage() == null ? "Could not read selected image." : error.getMessage(), Toast.LENGTH_LONG).show();
            }
        }
        renderImageStatus();
    }

    private void renderImageStatus() {
        if (imageStatus == null) return;
        imageStatus.setText(selectedImageAttachments.isEmpty() ? "" : selectedImageAttachments.size() + " image(s) attached · 500 KB total limit");
        imageStatus.setVisibility(selectedImageAttachments.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private String requestReply() throws Exception {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(BuildConfig.API_BASE_URL.replaceAll("/+$", "") + "/api/chat");
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(45000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");

            JSONObject payload = new JSONObject().put("messages", history);
            if (!selectedImageAttachments.isEmpty()) {
                JSONArray images = new JSONArray();
                for (JSONObject image : selectedImageAttachments) images.put(new JSONObject(image.toString()));
                payload.put("imageAttachments", images);
            }
            try (OutputStream output = connection.getOutputStream()) {
                output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }

            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300
                    ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder responseText = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) responseText.append(line);
            }

            JSONObject response = new JSONObject(responseText.toString());
            if (status < 200 || status >= 300) {
                throw new java.io.IOException(response.optString("error", "AI service is unavailable."));
            }
            String reply = response.optString("reply", "").trim();
            if (reply.isEmpty()) throw new java.io.IOException("The AI returned an empty response.");
            return reply;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private TextView addBubble(String label, String text, boolean isUser) {
        TextView bubble = new TextView(this);
        bubble.setText(label + "\n" + text);
        bubble.setTextColor(getColor(isUser ? R.color.user_text : R.color.message_text));
        bubble.setTextSize(15);
        int pad = dp(14);
        bubble.setPadding(pad, dp(11), pad, dp(11));
        bubble.setBackgroundResource(isUser ? R.drawable.bg_user : R.drawable.bg_assistant);

        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                isUser ? (int) (getResources().getDisplayMetrics().widthPixels * 0.78f)
                        : (int) (getResources().getDisplayMetrics().widthPixels * 0.88f),
                LinearLayout.LayoutParams.WRAP_CONTENT);
        params.bottomMargin = dp(12);
        params.gravity = isUser ? android.view.Gravity.END : android.view.Gravity.START;
        messageList.addView(bubble, params);
        scrollToBottom();
        return bubble;
    }

    private void scrollToBottom() {
        messageScroll.post(() -> messageScroll.fullScroll(View.FOCUS_DOWN));
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        networkExecutor.shutdownNow();
    }
}
