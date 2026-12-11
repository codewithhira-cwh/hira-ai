package com.codewithhira.hiraai;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private LinearLayout messageList;
    private ScrollView messageScroll;
    private EditText messageInput;
    private Button sendButton;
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

        addBubble("HIRA AI", "Welcome! I'm your AI assistant. Send a message to get started.", false);
        sendButton.setOnClickListener(v -> sendMessage());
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
        if (text.isEmpty() || !sendButton.isEnabled()) return;

        if (BuildConfig.API_BASE_URL.trim().isEmpty()) {
            Toast.makeText(this, "Backend URL is not configured yet.", Toast.LENGTH_LONG).show();
            return;
        }

        addBubble("YOU", text, true);
        messageInput.setText("");
        appendHistory("user", text);

        sendButton.setEnabled(false);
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
                if (!result.startsWith("Error:")) appendHistory("assistant", result);
                sendButton.setEnabled(true);
                sendButton.setText("Send");
                messageInput.requestFocus();
                scrollToBottom();
            });
        });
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
