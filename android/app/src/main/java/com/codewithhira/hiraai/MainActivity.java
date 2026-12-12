package com.codewithhira.hiraai;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.CookieHandler;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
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
    private Button accountButton;
    private TextView imageStatus;
    private Spinner modelSpinner;
    private final List<JSONObject> selectedImageAttachments = new ArrayList<>();
    private final List<ModelOption> modelOptions = new ArrayList<>();
    private static final int IMAGE_PICKER_REQUEST = 4201;
    private static final int MAX_IMAGE_BYTES = 500 * 1024;
    private final JSONArray history = new JSONArray();
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private volatile boolean signedIn = false;
    private volatile String selectedProviderId = "";
    private volatile String selectedModelId = "";
    private volatile boolean selectedModelSupportsVision = false;

    private static final class ModelOption {
        final String providerId;
        final String modelId;
        final String label;
        final boolean vision;
        ModelOption(String providerId, String modelId, String label, boolean vision) {
            this.providerId = providerId;
            this.modelId = modelId;
            this.label = label;
            this.vision = vision;
        }
        @Override public String toString() { return label; }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CookieHandler.setDefault(new CookieManager(null, CookiePolicy.ACCEPT_ALL));
        setContentView(R.layout.activity_main);

        messageList = findViewById(R.id.message_list);
        messageScroll = findViewById(R.id.message_scroll);
        messageInput = findViewById(R.id.message_input);
        sendButton = findViewById(R.id.send_button);
        attachImageButton = findViewById(R.id.attach_image_button);
        accountButton = findViewById(R.id.account_button);
        imageStatus = findViewById(R.id.image_status);
        modelSpinner = findViewById(R.id.model_spinner);

        addBubble("HIRA AI", "Welcome! Sign in to use account features. Select an available model to start chatting.", false);
        sendButton.setOnClickListener(v -> sendMessage());
        attachImageButton.setOnClickListener(v -> openImagePicker());
        accountButton.setOnClickListener(v -> {
            if (signedIn) logout(); else showLoginDialog();
        });
        modelSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) {
                if (position < 0 || position >= modelOptions.size()) return;
                ModelOption option = modelOptions.get(position);
                selectedProviderId = option.providerId;
                selectedModelId = option.modelId;
                selectedModelSupportsVision = option.vision;
                updateComposerState();
            }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent) {
                selectedProviderId = "";
                selectedModelId = "";
                selectedModelSupportsVision = false;
                updateComposerState();
            }
        });
        messageInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                sendMessage();
                return true;
            }
            return false;
        });
        checkSession();
    }

    private void checkSession() {
        networkExecutor.execute(() -> {
            try {
                JSONObject response = requestJson("/api/auth/me", "GET", null);
                JSONObject user = response.optJSONObject("user");
                signedIn = user != null;
                String display = user == null ? "" : user.optString("displayName", user.optString("email", "Account"));
                runOnUiThread(() -> {
                    accountButton.setText(signedIn ? "Sign out" : "Sign in");
                    Toast.makeText(this, signedIn ? "Signed in as " + display : "Sign in to enable image analysis.", Toast.LENGTH_SHORT).show();
                });
                loadModels();
            } catch (Exception error) {
                signedIn = false;
                runOnUiThread(() -> accountButton.setText("Sign in"));
                loadModels();
            }
        });
    }

    private void showLoginDialog() {
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int padding = dp(18);
        form.setPadding(padding, dp(8), padding, 0);
        EditText email = new EditText(this);
        email.setSingleLine(true);
        email.setHint("Email address");
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        form.addView(email);
        EditText password = new EditText(this);
        password.setSingleLine(true);
        password.setHint("Password");
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        form.addView(password);
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Sign in to HIRA AI")
                .setMessage("Use your existing HIRA AI account.")
                .setView(form)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Sign in", null)
                .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String emailValue = email.getText().toString().trim();
            String passwordValue = password.getText().toString();
            if (emailValue.isEmpty() || passwordValue.isEmpty()) {
                Toast.makeText(this, "Enter email and password.", Toast.LENGTH_SHORT).show();
                return;
            }
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
            networkExecutor.execute(() -> {
                try {
                    JSONObject body = new JSONObject().put("email", emailValue).put("password", passwordValue);
                    JSONObject result = requestJson("/api/auth/login", "POST", body);
                    JSONObject user = result.optJSONObject("user");
                    signedIn = user != null;
                    runOnUiThread(() -> {
                        dialog.dismiss();
                        accountButton.setText(signedIn ? "Sign out" : "Sign in");
                        Toast.makeText(this, signedIn ? "Login successful." : "Login response was incomplete.", Toast.LENGTH_LONG).show();
                        loadModels();
                    });
                } catch (Exception error) {
                    runOnUiThread(() -> {
                        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);
                        Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show();
                    });
                }
            });
        }));
        dialog.show();
    }

    private void logout() {
        networkExecutor.execute(() -> {
            try { requestJson("/api/auth/logout", "POST", new JSONObject()); }
            catch (Exception error) {
                runOnUiThread(() -> Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show());
                return;
            }
            signedIn = false;
            runOnUiThread(() -> {
                accountButton.setText("Sign in");
                selectedImageAttachments.clear();
                renderImageStatus();
                Toast.makeText(this, "Signed out.", Toast.LENGTH_SHORT).show();
                loadModels();
            });
        });
    }

    private void loadModels() {
        networkExecutor.execute(() -> {
            try {
                JSONObject response = requestJson(signedIn ? "/api/models/account" : "/api/models", "GET", null);
                JSONArray providers = response.optJSONArray("providers");
                List<ModelOption> found = new ArrayList<>();
                if (providers != null) {
                    for (int i = 0; i < providers.length(); i++) {
                        JSONObject provider = providers.optJSONObject(i);
                        if (provider == null || !(provider.optBoolean("available", provider.optBoolean("configured")))) continue;
                        JSONArray models = provider.optJSONArray("models");
                        if (models == null) continue;
                        for (int j = 0; j < models.length(); j++) {
                            JSONObject model = models.optJSONObject(j);
                            if (model == null) continue;
                            String providerId = provider.optString("id", "");
                            String modelId = model.optString("id", "");
                            if (providerId.isEmpty() || modelId.isEmpty()) continue;
                            boolean vision = model.optBoolean("visionSupported", false);
                            found.add(new ModelOption(providerId, modelId,
                                    provider.optString("name", providerId) + " · " + model.optString("name", modelId) + (vision ? " · Images" : " · Text only"), vision));
                        }
                    }
                }
                runOnUiThread(() -> {
                    modelOptions.clear();
                    modelOptions.addAll(found);
                    ArrayAdapter<ModelOption> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, modelOptions);
                    adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
                    modelSpinner.setAdapter(adapter);
                    if (modelOptions.isEmpty()) {
                        selectedProviderId = "";
                        selectedModelId = "";
                        selectedModelSupportsVision = false;
                        addBubble("HIRA AI", "No available model found. Configure a provider on the backend, then refresh by signing in again.", false);
                    }
                    updateComposerState();
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    modelOptions.clear();
                    selectedProviderId = "";
                    selectedModelId = "";
                    selectedModelSupportsVision = false;
                    updateComposerState();
                    Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void updateComposerState() {
        if (attachImageButton == null) return;
        boolean canAttach = signedIn && selectedModelSupportsVision;
        attachImageButton.setEnabled(canAttach && sendButton.isEnabled());
        attachImageButton.setAlpha(canAttach ? 1f : 0.45f);
        if (!canAttach && !selectedImageAttachments.isEmpty()) {
            selectedImageAttachments.clear();
            renderImageStatus();
        }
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
        if (!selectedImageAttachments.isEmpty() && (!signedIn || !selectedModelSupportsVision)) {
            Toast.makeText(this, "Sign in and select a vision-enabled model first.", Toast.LENGTH_LONG).show();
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
                answer = "Error: " + safeMessage(e);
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
                sendButton.setText("Send");
                updateComposerState();
                messageInput.requestFocus();
                scrollToBottom();
            });
        });
    }

    private void openImagePicker() {
        if (!signedIn || !selectedModelSupportsVision) {
            Toast.makeText(this, "Sign in and select a vision-enabled model first.", Toast.LENGTH_LONG).show();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/jpeg", "image/png", "image/webp"});
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try { startActivityForResult(intent, IMAGE_PICKER_REQUEST); }
        catch (Exception error) { Toast.makeText(this, "Image picker is unavailable on this device.", Toast.LENGTH_LONG).show(); }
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
                        if (output.size() + count > MAX_IMAGE_BYTES) throw new java.io.IOException("Image attachments exceed 500 KB.");
                        output.write(buffer, 0, count);
                    }
                    bytes = output.toByteArray();
                }
                if (bytes.length == 0 || existingBytes + bytes.length > MAX_IMAGE_BYTES) {
                    Toast.makeText(this, "All images together must be no larger than 500 KB.", Toast.LENGTH_LONG).show();
                    break;
                }
                selectedImageAttachments.add(new JSONObject().put("mimeType", mime).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)));
                existingBytes += bytes.length;
            } catch (Exception error) {
                Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show();
            }
        }
        renderImageStatus();
    }

    private void renderImageStatus() {
        imageStatus.setText(selectedImageAttachments.isEmpty() ? "" : selectedImageAttachments.size() + " image(s) attached · 500 KB total limit");
        imageStatus.setVisibility(selectedImageAttachments.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private String requestReply() throws Exception {
        JSONObject payload = new JSONObject().put("messages", history)
                .put("providerId", selectedProviderId).put("model", selectedModelId);
        if (!selectedImageAttachments.isEmpty()) {
            JSONArray images = new JSONArray();
            for (JSONObject image : selectedImageAttachments) images.put(new JSONObject(image.toString()));
            payload.put("imageAttachments", images);
        }
        JSONObject response = requestJson("/api/chat", "POST", payload);
        String reply = response.optString("reply", "").trim();
        if (reply.isEmpty()) throw new java.io.IOException("The AI returned an empty response.");
        return reply;
    }

    private JSONObject requestJson(String path, String method, JSONObject payload) throws Exception {
        if (BuildConfig.API_BASE_URL.trim().isEmpty()) throw new java.io.IOException("Backend URL is not configured yet.");
        HttpURLConnection connection = null;
        try {
            URL url = new URL(BuildConfig.API_BASE_URL.replaceAll("/+$", "") + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(45000);
            connection.setRequestProperty("Accept", "application/json");
            if (payload != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            if (stream == null) throw new java.io.IOException("Server returned HTTP " + status + ".");
            StringBuilder responseText = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) responseText.append(line);
            }
            JSONObject response = new JSONObject(responseText.toString());
            if (status < 200 || status >= 300) throw new java.io.IOException(response.optString("error", "Server returned HTTP " + status + "."));
            return response;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? "Request failed. Check your connection and backend settings." : message;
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
