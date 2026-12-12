package com.codewithhira.hiraai;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.HorizontalScrollView;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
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
import java.net.URI;
import java.net.HttpCookie;
import java.util.Map;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import android.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

public class MainActivity extends Activity {
    private LinearLayout messageList;
    private ScrollView messageScroll;
    private EditText messageInput;
    private Button sendButton;
    private Button attachImageButton;
    private Button accountButton;
    private Button newChatButton;
    private Button historyButton;
    private TextView imageStatus;
    private Spinner modelSpinner;
    private final List<JSONObject> selectedImageAttachments = new ArrayList<>();
    private final List<ModelOption> modelOptions = new ArrayList<>();
    private static final int IMAGE_PICKER_REQUEST = 4201;
    private static final int MAX_IMAGE_BYTES = 500 * 1024;
    private final JSONArray history = new JSONArray();
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private volatile boolean signedIn = false;
    private volatile String cloudConversationId = null;
    private String oldestMessageAt = null;
    private String oldestMessageId = null;
    private boolean olderMessagesAvailable = false;
    private Button olderMessagesButton;
    private Button scrollLatestButton;
    private boolean emptyStateVisible = false;
    private CookieManager cookieManager;
    private static final String SESSION_KEY_ALIAS = "com.codewithhira.hiraai.session.v1";
    private static final String SESSION_PREFS = "hira_secure_session";
    private static final String SESSION_BLOB_KEY = "encrypted_cookie";
    private volatile String selectedProviderId = "";
    private volatile String selectedModelId = "";
    private volatile boolean selectedModelSupportsVision = false;
    private volatile boolean conversationBusy = false;
    private volatile boolean generating = false;
    private volatile boolean generationCancelled = false;
    private final AtomicReference<HttpURLConnection> activeStreamConnection = new AtomicReference<>();
    private volatile String cloudSaveWarning = "";
    private volatile boolean sessionCheckFailed = false;
    private Button retryButton;
    private Button editPromptButton;
    private TextView lastUserPromptBubble;
    private volatile String lastUserMessageId = null;
    private volatile boolean pendingUserMessageSavedToCloud = false;
    private String lastRenderedDateKey = null;

    private static final class ApiException extends java.io.IOException {
        final int statusCode;
        ApiException(int statusCode, String message) {
            super(message);
            this.statusCode = statusCode;
        }
    }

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
        cookieManager = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
        CookieHandler.setDefault(cookieManager);
        restoreSessionCookie();
        setContentView(R.layout.activity_main);

        messageList = findViewById(R.id.message_list);
        messageScroll = findViewById(R.id.message_scroll);
        scrollLatestButton = findViewById(R.id.scroll_latest_button);
        scrollLatestButton.setOnClickListener(v -> scrollToBottom());
        messageScroll.setOnScrollChangeListener((View v, int scrollX, int scrollY, int oldScrollX, int oldScrollY) -> updateScrollLatestButton());
        messageInput = findViewById(R.id.message_input);
        sendButton = findViewById(R.id.send_button);
        attachImageButton = findViewById(R.id.attach_image_button);
        accountButton = findViewById(R.id.account_button);
        newChatButton = findViewById(R.id.new_chat_button);
        historyButton = findViewById(R.id.history_button);
        imageStatus = findViewById(R.id.image_status);
        modelSpinner = findViewById(R.id.model_spinner);

        showEmptyChatState("What can I help you with?", "Choose a prompt or write your own message.");
        newChatButton.setEnabled(false);
        historyButton.setEnabled(false);
        sendButton.setOnClickListener(v -> { if (generating) stopGeneration(); else sendMessage(); });
        attachImageButton.setOnClickListener(v -> openImagePicker());
        accountButton.setOnClickListener(v -> {
            if (signedIn) logout();
            else if (sessionCheckFailed) checkSession();
            else showLoginDialog();
        });
        newChatButton.setOnClickListener(v -> startNewCloudConversation());
        historyButton.setOnClickListener(v -> showCloudConversationHistory());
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
                sessionCheckFailed = false;
                String display = user == null ? "" : user.optString("displayName", user.optString("email", "Account"));
                runOnUiThread(() -> {
                    accountButton.setText(signedIn ? "Sign out" : "Sign in");
                    newChatButton.setEnabled(signedIn);
                    historyButton.setEnabled(signedIn);
                    Toast.makeText(this, signedIn ? "Signed in as " + display : "Sign in to enable image analysis.", Toast.LENGTH_SHORT).show();
                });
                loadModels();
                if (signedIn) loadCloudConversations(false);
            } catch (ApiException error) {
                if (error.statusCode == 401) {
                    signedIn = false;
                    sessionCheckFailed = false;
                    clearStoredSessionCookie();
                    runOnUiThread(() -> {
                        accountButton.setText("Sign in");
                        newChatButton.setEnabled(false);
                        historyButton.setEnabled(false);
                    });
                } else {
                    sessionCheckFailed = true;
                    runOnUiThread(() -> {
                        accountButton.setText("Retry connection");
                        newChatButton.setEnabled(false);
                        historyButton.setEnabled(false);
                        Toast.makeText(this, "Could not verify your session. Your saved sign-in has been kept. " + safeMessage(error), Toast.LENGTH_LONG).show();
                    });
                }
                loadModels();
            } catch (Exception error) {
                sessionCheckFailed = true;
                runOnUiThread(() -> {
                    accountButton.setText("Retry connection");
                    newChatButton.setEnabled(false);
                    historyButton.setEnabled(false);
                    Toast.makeText(this, "Network error while checking session. Your saved sign-in has been kept. " + safeMessage(error), Toast.LENGTH_LONG).show();
                });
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
                        newChatButton.setEnabled(signedIn);
                        historyButton.setEnabled(signedIn);
                        Toast.makeText(this, signedIn ? "Login successful." : "Login response was incomplete.", Toast.LENGTH_LONG).show();
                        loadModels();
                        if (signedIn) loadCloudConversations(false);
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
            clearStoredSessionCookie();
            signedIn = false;
            cloudConversationId = null;
            lastUserMessageId = null;
            lastUserPromptBubble = null;
            oldestMessageAt = null;
            oldestMessageId = null;
            olderMessagesAvailable = false;
            olderMessagesButton = null;
            synchronized (history) { while (history.length() > 0) history.remove(0); }
            runOnUiThread(() -> {
                accountButton.setText("Sign in");
                newChatButton.setEnabled(false);
                historyButton.setEnabled(false);
                messageList.removeAllViews();
                emptyStateVisible = false;
                lastRenderedDateKey = null;
                addBubble("HIRA AI", "You are signed out. Sign in to access cloud conversations.", false);
                selectedImageAttachments.clear();
                renderImageStatus();
                Toast.makeText(this, "Signed out.", Toast.LENGTH_SHORT).show();
                loadModels();
            });
        });
    }

    private void loadModels() {
        final String previousProviderId = selectedProviderId;
        final String previousModelId = selectedModelId;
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
                    } else {
                        int restorePosition = -1;
                        for (int index = 0; index < modelOptions.size(); index++) {
                            ModelOption option = modelOptions.get(index);
                            if (option.providerId.equals(previousProviderId)
                                    && option.modelId.equals(previousModelId)) {
                                restorePosition = index;
                                break;
                            }
                        }
                        // Keep the user's choice when it still exists; otherwise use the first available model.
                        modelSpinner.setSelection(restorePosition >= 0 ? restorePosition : 0);
                    }
                    updateComposerState();
                });
            } catch (Exception error) {
                boolean sessionExpired = error instanceof ApiException
                        && ((ApiException) error).statusCode == 401;
                if (sessionExpired) {
                    clearStoredSessionCookie();
                    signedIn = false;
                }
                runOnUiThread(() -> {
                    if (sessionExpired) {
                        modelOptions.clear();
                        selectedProviderId = "";
                        selectedModelId = "";
                        selectedModelSupportsVision = false;
                        ArrayAdapter<ModelOption> adapter = new ArrayAdapter<>(
                                this, android.R.layout.simple_spinner_item, modelOptions);
                        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
                        modelSpinner.setAdapter(adapter);
                        accountButton.setText("Sign in");
                        newChatButton.setEnabled(false);
                        historyButton.setEnabled(false);
                        Toast.makeText(this, "Session expired. Sign in again.", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(this,
                                "Couldn't refresh models. Your existing model selection was kept. "
                                        + safeMessage(error),
                                Toast.LENGTH_LONG).show();
                    }
                    updateComposerState();
                });
            }
        });
    }

    private void refreshInteractionState() {
        boolean busy = conversationBusy || generating;
        if (sendButton != null) sendButton.setEnabled(generating || !conversationBusy);
        if (messageInput != null) messageInput.setEnabled(!busy);
        if (modelSpinner != null) modelSpinner.setEnabled(!busy);
        if (accountButton != null) accountButton.setEnabled(!conversationBusy);
        if (newChatButton != null) newChatButton.setEnabled(signedIn && !busy);
        if (historyButton != null) historyButton.setEnabled(signedIn && !busy);
        updateComposerState();
    }

    private void setConversationBusy(boolean busy) {
        conversationBusy = busy;
        runOnUiThread(this::refreshInteractionState);
    }

    private void setGenerating(boolean active) {
        generating = active;
        runOnUiThread(this::refreshInteractionState);
    }

    private void updateComposerState() {
        if (attachImageButton == null) return;
        boolean canAttach = signedIn && selectedModelSupportsVision;
        attachImageButton.setEnabled(canAttach && !conversationBusy && !generating);
        attachImageButton.setAlpha(canAttach ? 1f : 0.45f);
        if (!canAttach && !selectedImageAttachments.isEmpty()) {
            selectedImageAttachments.clear();
            renderImageStatus();
        }
    }


    private void showEmptyChatState(String title, String subtitle) {
        if (messageList == null) return;
        messageList.removeAllViews();
        emptyStateVisible = true;

        TextView heading = new TextView(this);
        heading.setText(title);
        heading.setTextColor(getColor(R.color.primary_text));
        heading.setTextSize(22);
        heading.setGravity(android.view.Gravity.CENTER);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        LinearLayout.LayoutParams headingParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        headingParams.setMargins(dp(12), dp(44), dp(12), dp(8));
        messageList.addView(heading, headingParams);

        TextView description = new TextView(this);
        description.setText(subtitle);
        description.setTextColor(getColor(R.color.muted_text));
        description.setTextSize(13);
        description.setGravity(android.view.Gravity.CENTER);
        LinearLayout.LayoutParams descriptionParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        descriptionParams.setMargins(dp(16), 0, dp(16), dp(20));
        messageList.addView(description, descriptionParams);

        String[] suggestions = new String[]{
                "Explain a topic step by step",
                "Help me debug my code",
                "Create a study plan"
        };
        for (String suggestion : suggestions) {
            Button promptButton = new Button(this);
            promptButton.setText(suggestion);
            promptButton.setAllCaps(false);
            promptButton.setOnClickListener(view -> {
                messageInput.setText(suggestion);
                messageInput.setSelection(messageInput.getText().length());
                messageInput.requestFocus();
            });
            LinearLayout.LayoutParams promptParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            promptParams.setMargins(dp(20), dp(4), dp(20), dp(4));
            messageList.addView(promptButton, promptParams);
        }
        messageList.post(this::updateScrollLatestButton);
    }

    private void startNewCloudConversation() {
        if (!signedIn) {
            Toast.makeText(this, "Sign in to create cloud conversations.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (conversationBusy || generating) return;
        setConversationBusy(true);
        runOnUiThread(() -> {
            cloudConversationId = null;
            lastUserMessageId = null;
            lastUserPromptBubble = null;
            oldestMessageAt = null;
            oldestMessageId = null;
            olderMessagesAvailable = false;
            olderMessagesButton = null;
            lastRenderedDateKey = null;
            clearRetryButton();
            clearEditPromptButton();
            synchronized (history) { while (history.length() > 0) history.remove(0); }
            messageList.removeAllViews();
            selectedImageAttachments.clear();
            renderImageStatus();
            showEmptyChatState("Start a new conversation", "Your chat will be saved when you send the first message.");
            setConversationBusy(false);
        });
    }

    private void loadCloudConversations(boolean showPicker) {
        loadCloudConversations(showPicker, 0, new JSONArray());
    }

    private void loadCloudConversations(boolean showPicker, int offset, JSONArray existing) {
        if (!signedIn) return;
        networkExecutor.execute(() -> {
            try {
                JSONObject response = requestJson("/api/conversations?limit=50&offset=" + offset, "GET", null);
                JSONArray page = response.optJSONArray("conversations");
                if (page == null) page = new JSONArray();
                JSONArray combined = new JSONArray();
                if (existing != null) {
                    for (int i = 0; i < existing.length(); i++) {
                        JSONObject item = existing.optJSONObject(i);
                        if (item != null) combined.put(item);
                    }
                }
                for (int i = 0; i < page.length(); i++) {
                    JSONObject item = page.optJSONObject(i);
                    if (item != null) combined.put(item);
                }
                final JSONArray items = combined;
                final boolean hasMore = response.optBoolean("hasMore", false);
                runOnUiThread(() -> {
                    historyButton.setEnabled(signedIn && !conversationBusy && !generating && items.length() > 0);
                    if (showPicker) showConversationPicker(items, hasMore);
                });
            } catch (Exception error) {
                runOnUiThread(() -> Toast.makeText(this, "Cloud history unavailable: " + safeMessage(error), Toast.LENGTH_LONG).show());
            }
        });
    }

    private void showCloudConversationHistory() {
        if (!signedIn) return;
        loadCloudConversations(true);
    }

    private void showConversationPicker(JSONArray conversations, boolean hasMore) {
        if (conversations.length() == 0) {
            Toast.makeText(this, "No saved cloud conversations yet.", Toast.LENGTH_SHORT).show();
            return;
        }
        String[] labels = new String[conversations.length()];
        for (int i = 0; i < conversations.length(); i++) {
            JSONObject item = conversations.optJSONObject(i);
            labels[i] = item == null ? "Conversation" : item.optString("title", "New conversation");
        }
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle("Cloud conversation history")
                .setItems(labels, (owner, which) -> {
                    JSONObject item = conversations.optJSONObject(which);
                    if (item != null) openCloudConversation(item.optString("id", ""));
                })
                .setNegativeButton("Close", null);
        if (hasMore) {
            builder.setPositiveButton("Load more", (owner, which) ->
                    loadCloudConversations(true, conversations.length(), conversations));
        }
        AlertDialog dialog = builder.create();
        dialog.setOnShowListener(ignored -> dialog.getListView().setOnItemLongClickListener((parent, view, position, id) -> {
            JSONObject item = conversations.optJSONObject(position);
            if (item == null) return true;
            String conversationId = item.optString("id", "");
            String title = item.optString("title", "this conversation");
            new AlertDialog.Builder(this)
                    .setTitle(title)
                    .setItems(new String[]{"Rename", "Delete"}, (menu, choice) -> {
                        if (choice == 0) renameCloudConversation(conversationId, title);
                        else new AlertDialog.Builder(this)
                                .setTitle("Delete conversation?")
                                .setMessage("Delete \"" + title + "\" and its saved messages?")
                                .setNegativeButton("Cancel", null)
                                .setPositiveButton("Delete", (confirm, which) -> deleteCloudConversation(conversationId))
                                .show();
                    })
                    .setNegativeButton("Cancel", null)
                    .show();
            return true;
        }));
        dialog.show();
    }

    private void renameCloudConversation(String conversationId, String currentTitle) {
        if (conversationId == null || conversationId.isEmpty() || conversationBusy || generating) return;
        EditText titleInput = new EditText(this);
        titleInput.setSingleLine(true);
        titleInput.setText(currentTitle);
        titleInput.setSelection(titleInput.getText().length());
        titleInput.setHint("Conversation title");
        new AlertDialog.Builder(this)
                .setTitle("Rename conversation")
                .setView(titleInput)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Save", (dialog, which) -> {
                    String newTitle = titleInput.getText().toString().trim();
                    if (newTitle.isEmpty() || newTitle.length() > 160) {
                        Toast.makeText(this, "Title must be between 1 and 160 characters.", Toast.LENGTH_LONG).show();
                        return;
                    }
                    setConversationBusy(true);
                    networkExecutor.execute(() -> {
                        try {
                            requestJson("/api/conversations/" + conversationId, "PATCH",
                                    new JSONObject().put("title", newTitle));
                            runOnUiThread(() -> Toast.makeText(this, "Conversation renamed.", Toast.LENGTH_SHORT).show());
                            loadCloudConversations(true);
                        } catch (Exception error) {
                            runOnUiThread(() -> Toast.makeText(this, "Rename failed: " + safeMessage(error), Toast.LENGTH_LONG).show());
                        } finally {
                            setConversationBusy(false);
                        }
                    });
                })
                .show();
    }

    private void deleteCloudConversation(String conversationId) {
        if (conversationId == null || conversationId.isEmpty() || conversationBusy || generating) return;
        setConversationBusy(true);
        networkExecutor.execute(() -> {
            try {
                requestJson("/api/conversations/" + conversationId, "DELETE", null);
                runOnUiThread(() -> {
                    if (conversationId.equals(cloudConversationId)) {
                        cloudConversationId = null;
                        oldestMessageAt = null;
                        oldestMessageId = null;
                        olderMessagesAvailable = false;
                        olderMessagesButton = null;
                        synchronized (history) { while (history.length() > 0) history.remove(0); }
                        messageList.removeAllViews();
                        emptyStateVisible = false;
                        lastRenderedDateKey = null;
                        addBubble("HIRA AI", "Conversation deleted. Start a new chat whenever you are ready.", false);
                    }
                    Toast.makeText(this, "Conversation deleted.", Toast.LENGTH_SHORT).show();
                });
                loadCloudConversations(false);
            } catch (Exception error) {
                runOnUiThread(() -> Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show());
            } finally {
                setConversationBusy(false);
            }
        });
    }

    private void openCloudConversation(String conversationId) {
        if (conversationId == null || conversationId.isEmpty() || conversationBusy || generating) return;
        setConversationBusy(true);
        networkExecutor.execute(() -> {
            try {
                JSONObject response = requestJson("/api/conversations/" + conversationId + "/messages?limit=100", "GET", null);
                JSONArray messages = response.optJSONArray("messages");
                if (messages == null) messages = new JSONArray();
                JSONArray restored = new JSONArray();
                List<String[]> bubbles = new ArrayList<>();
                JSONObject oldestMessage = messages.length() > 0 ? messages.optJSONObject(0) : null;
                final String firstMessageAt = oldestMessage == null ? null : oldestMessage.optString("created_at", null);
                final String firstMessageId = oldestMessage == null ? null : oldestMessage.optString("id", null);
                final boolean hasOlderMessages = response.optBoolean("hasMore", false);
                for (int i = 0; i < messages.length(); i++) {
                    JSONObject message = messages.optJSONObject(i);
                    if (message == null) continue;
                    String role = message.optString("role", "");
                    String content = message.optString("content", "");
                    if (!"user".equals(role) && !"assistant".equals(role)) continue;
                    restored.put(new JSONObject().put("role", role).put("content", content));
                    bubbles.add(new String[]{"user".equals(role) ? "YOU" : "HIRA AI", content, "user".equals(role) ? "1" : "0", message.optString("created_at", "")});
                }
                JSONObject latestUserMessage = null;
                for (int i = messages.length() - 1; i >= 0; i--) {
                    JSONObject candidate = messages.optJSONObject(i);
                    if (candidate != null && "user".equals(candidate.optString("role"))) {
                        latestUserMessage = candidate;
                        break;
                    }
                }
                final String loadedLastUserMessageId = latestUserMessage == null
                        ? null : latestUserMessage.optString("id", null);
                runOnUiThread(() -> {
                    cloudConversationId = conversationId;
                    oldestMessageAt = firstMessageAt;
                    oldestMessageId = firstMessageId;
                    olderMessagesAvailable = hasOlderMessages;
                    synchronized (history) {
                        while (history.length() > 0) history.remove(0);
                        for (int i = 0; i < restored.length(); i++) {
                            try { history.put(restored.getJSONObject(i)); }
                            catch (org.json.JSONException ignored) { }
                        }
                    }
                    messageList.removeAllViews();
                    emptyStateVisible = false;
                    lastRenderedDateKey = null;
                    olderMessagesButton = null;
                    clearRetryButton();
                    clearEditPromptButton();
                    lastUserMessageId = null;
                    lastUserPromptBubble = null;
                    if (olderMessagesAvailable) addOlderMessagesButton();
                    lastUserMessageId = loadedLastUserMessageId;
                    for (String[] bubble : bubbles) {
                        TextView rendered = addBubble(bubble[0], bubble[1], "1".equals(bubble[2]), bubble[3]);
                        if ("1".equals(bubble[2])) lastUserPromptBubble = rendered;
                    }
                    if (bubbles.isEmpty()) {
                        showEmptyChatState("This conversation is empty", "Send a message or choose a prompt below.");
                    } else if (lastUserPromptBubble != null &&
                            "assistant".equals(restored.optJSONObject(restored.length() - 1).optString("role", ""))) {
                        showEditPromptButton();
                    }
                    scrollToBottom();
                });
            } catch (Exception error) {
                runOnUiThread(() -> Toast.makeText(this, safeMessage(error), Toast.LENGTH_LONG).show());
            } finally {
                setConversationBusy(false);
            }
        });
    }

    private JSONObject saveCloudMessage(String role, String content, String model) throws Exception {
        if (!signedIn) return new JSONObject();
        if (cloudConversationId == null || cloudConversationId.isEmpty()) {
            JSONObject created = requestJson("/api/conversations", "POST", new JSONObject().put("title", makeConversationTitle(content)));
            JSONObject conversation = created.optJSONObject("conversation");
            if (conversation == null || conversation.optString("id", "").isEmpty()) throw new java.io.IOException("Could not create cloud conversation.");
            cloudConversationId = conversation.optString("id");
        }
        JSONObject payload = new JSONObject().put("role", role).put("content", content);
        if (model != null && !model.isEmpty()) payload.put("model", model);
        return requestJson("/api/conversations/" + cloudConversationId + "/messages", "POST", payload);
    }

    private String makeConversationTitle(String content) {
        String title = content == null ? "New conversation" : content.trim().replaceAll("\\s+", " ");
        if (title.isEmpty()) return "New conversation";
        return title.length() > 60 ? title.substring(0, 57) + "..." : title;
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
        if (conversationBusy || generating || (text.isEmpty() && selectedImageAttachments.isEmpty()) || !sendButton.isEnabled()) return;
        if (BuildConfig.API_BASE_URL.trim().isEmpty()) {
            Toast.makeText(this, "Backend URL is not configured yet.", Toast.LENGTH_LONG).show();
            return;
        }
        if (!selectedImageAttachments.isEmpty() && (!signedIn || !selectedModelSupportsVision)) {
            Toast.makeText(this, "Sign in and select a vision-enabled model first.", Toast.LENGTH_LONG).show();
            return;
        }

        clearRetryButton();
        clearEditPromptButton();
        if (emptyStateVisible) {
            messageList.removeAllViews();
            emptyStateVisible = false;
        }
        pendingUserMessageSavedToCloud = false;
        lastUserMessageId = null;
        lastUserPromptBubble = addBubble("YOU", text.isEmpty() ? "[Image attachment]" : text, true);
        messageInput.setText("");
        appendHistory("user", text.isEmpty() ? "Please analyze the attached image(s)." : text);
        generationCancelled = false;
        setGenerating(true);
        sendButton.setEnabled(true);
        attachImageButton.setEnabled(false);
        sendButton.setText("Stop");
        TextView waiting = addBubble("HIRA AI", "Thinking...", false);

        networkExecutor.execute(() -> {
            String answer;
            try {
                final boolean[] firstChunk = {true};
                answer = requestReply(delta -> runOnUiThread(() -> {
                    if (firstChunk[0]) {
                        waiting.setText("HIRA AI\n");
                        firstChunk[0] = false;
                    }
                    waiting.append(delta);
                    scrollToBottom();
                }));
            } catch (Exception e) {
                answer = generationCancelled ? "Generation stopped." : "Error: " + safeMessage(e);
            }
            final String result = answer;
            runOnUiThread(() -> {
                waiting.setText("HIRA AI\n" + result);
                if (!generationCancelled && !result.startsWith("Error:")) {
                    appendHistory("assistant", result);
                    selectedImageAttachments.clear();
                    renderImageStatus();
                    pendingUserMessageSavedToCloud = false;
                    showEditPromptButton();
                } else {
                    showRetryButton(waiting);
                }
                setGenerating(false);
                sendButton.setText("Send");
                generationCancelled = false;
                refreshInteractionState();
                if (!cloudSaveWarning.isEmpty() && !result.startsWith("Error:")) {
                    Toast.makeText(this, cloudSaveWarning, Toast.LENGTH_LONG).show();
                }
                messageInput.requestFocus();
                scrollToBottom();
            });
        });
    }

    private void showRetryButton(TextView waiting) {
        clearRetryButton();
        retryButton = new Button(this);
        retryButton.setText("Retry response");
        retryButton.setOnClickListener(view -> retryLastMessage(waiting));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.gravity = android.view.Gravity.START;
        params.bottomMargin = dp(12);
        messageList.addView(retryButton, params);
        scrollToBottom();
    }

    private void clearRetryButton() {
        if (retryButton != null) {
            messageList.removeView(retryButton);
            retryButton = null;
        }
    }

    private void showEditPromptButton() {
        clearEditPromptButton();
        if (lastUserPromptBubble == null) return;
        editPromptButton = new Button(this);
        editPromptButton.setText("Edit last prompt");
        editPromptButton.setOnClickListener(view -> editLastPrompt());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.gravity = android.view.Gravity.END;
        params.bottomMargin = dp(12);
        messageList.addView(editPromptButton, params);
        scrollToBottom();
    }

    private void clearEditPromptButton() {
        if (editPromptButton != null) {
            messageList.removeView(editPromptButton);
            editPromptButton = null;
        }
    }

    private void editLastPrompt() {
        if (conversationBusy || generating || lastUserPromptBubble == null) return;
        String current = lastUserPromptBubble.getText().toString();
        int separator = current.indexOf("\n");
        if (separator >= 0) current = current.substring(separator + 1);
        if (current.equals("[Image attachment]")) {
            Toast.makeText(this, "Image prompts cannot be edited yet. Send a new message instead.", Toast.LENGTH_LONG).show();
            return;
        }
        EditText editor = new EditText(this);
        editor.setText(current);
        editor.setSelection(editor.getText().length());
        editor.setMinLines(2);
        editor.setMaxLines(8);
        new AlertDialog.Builder(this)
                .setTitle("Edit your prompt")
                .setView(editor)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Update & regenerate", (dialog, which) -> {
                    String revised = editor.getText().toString().trim();
                    if (revised.isEmpty()) {
                        Toast.makeText(this, "Prompt cannot be empty.", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    applyEditedPrompt(revised);
                })
                .show();
    }

    private void applyEditedPrompt(String revised) {
        if (conversationBusy || generating || lastUserPromptBubble == null) return;
        final String conversationId = cloudConversationId;
        final String messageId = lastUserMessageId;
        if (signedIn && conversationId != null && !conversationId.isEmpty() &&
                (messageId == null || messageId.isEmpty())) {
            Toast.makeText(this, "The saved message ID is unavailable. Reload this conversation before editing.", Toast.LENGTH_LONG).show();
            return;
        }
        setConversationBusy(true);
        networkExecutor.execute(() -> {
            try {
                if (signedIn && conversationId != null && !conversationId.isEmpty()) {
                    JSONObject body = new JSONObject().put("content", revised);
                    requestJson("/api/conversations/" + conversationId + "/messages/" + messageId, "PATCH", body);
                }
                runOnUiThread(() -> {
                    int bubbleIndex = messageList.indexOfChild(lastUserPromptBubble);
                    if (bubbleIndex < 0) {
                        setConversationBusy(false);
                        return;
                    }
                    for (int i = messageList.getChildCount() - 1; i > bubbleIndex; i--) {
                        View child = messageList.getChildAt(i);
                        messageList.removeViewAt(i);
                    }
                    clearRetryButton();
                    clearEditPromptButton();
                    lastUserPromptBubble.setText("YOU\n" + revised);
                    int userHistoryIndex = -1;
                    synchronized (history) {
                        for (int i = history.length() - 1; i >= 0; i--) {
                            JSONObject item = history.optJSONObject(i);
                            if (item != null && "user".equals(item.optString("role"))) {
                                userHistoryIndex = i;
                                break;
                            }
                        }
                        if (userHistoryIndex >= 0) {
                            try { history.put(userHistoryIndex, new JSONObject().put("role", "user").put("content", revised)); }
                            catch (org.json.JSONException ignored) { }
                            while (history.length() > userHistoryIndex + 1) history.remove(history.length() - 1);
                        }
                    }
                    if (userHistoryIndex < 0) {
                        setConversationBusy(false);
                        Toast.makeText(this, "Could not locate the prompt in local chat history.", Toast.LENGTH_LONG).show();
                        return;
                    }
                    pendingUserMessageSavedToCloud = signedIn && conversationId != null && !conversationId.isEmpty();
                    TextView waiting = addBubble("HIRA AI", "Regenerating...", false);
                    setConversationBusy(false);
                    generateEditedResponse(waiting);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    setConversationBusy(false);
                    Toast.makeText(this, "Prompt could not be updated: " + safeMessage(error), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void generateEditedResponse(TextView waiting) {
        generationCancelled = false;
        setGenerating(true);
        sendButton.setEnabled(true);
        sendButton.setText("Stop");
        attachImageButton.setEnabled(false);
        networkExecutor.execute(() -> {
            String answer;
            try {
                final boolean[] firstChunk = {true};
                answer = requestReply(delta -> runOnUiThread(() -> {
                    if (firstChunk[0]) {
                        waiting.setText("HIRA AI\n");
                        firstChunk[0] = false;
                    }
                    waiting.append(delta);
                    scrollToBottom();
                }));
            } catch (Exception error) {
                answer = generationCancelled ? "Generation stopped." : "Error: " + safeMessage(error);
            }
            final String result = answer;
            runOnUiThread(() -> {
                waiting.setText("HIRA AI\n" + result);
                if (!generationCancelled && !result.startsWith("Error:")) {
                    appendHistory("assistant", result);
                    pendingUserMessageSavedToCloud = false;
                    showEditPromptButton();
                } else {
                    showRetryButton(waiting);
                }
                setGenerating(false);
                sendButton.setText("Send");
                generationCancelled = false;
                refreshInteractionState();
                if (!cloudSaveWarning.isEmpty() && !result.startsWith("Error:")) {
                    Toast.makeText(this, cloudSaveWarning, Toast.LENGTH_LONG).show();
                }
                messageInput.requestFocus();
                scrollToBottom();
            });
        });
    }

    private void retryLastMessage(TextView waiting) {
        if (conversationBusy || generating || retryButton == null) return;
        clearRetryButton();
        generationCancelled = false;
        setGenerating(true);
        sendButton.setEnabled(true);
        sendButton.setText("Stop");
        attachImageButton.setEnabled(false);
        waiting.setText("HIRA AI\nRetrying...");
        networkExecutor.execute(() -> {
            String answer;
            try {
                final boolean[] firstChunk = {true};
                answer = requestReply(delta -> runOnUiThread(() -> {
                    if (firstChunk[0]) {
                        waiting.setText("HIRA AI\n");
                        firstChunk[0] = false;
                    }
                    waiting.append(delta);
                    scrollToBottom();
                }));
            } catch (Exception error) {
                answer = generationCancelled ? "Generation stopped." : "Error: " + safeMessage(error);
            }
            final String result = answer;
            runOnUiThread(() -> {
                waiting.setText("HIRA AI\n" + result);
                if (!generationCancelled && !result.startsWith("Error:")) {
                    appendHistory("assistant", result);
                    selectedImageAttachments.clear();
                    renderImageStatus();
                    pendingUserMessageSavedToCloud = false;
                    showEditPromptButton();
                } else {
                    showRetryButton(waiting);
                }
                setGenerating(false);
                sendButton.setText("Send");
                generationCancelled = false;
                refreshInteractionState();
                if (!cloudSaveWarning.isEmpty() && !result.startsWith("Error:")) {
                    Toast.makeText(this, cloudSaveWarning, Toast.LENGTH_LONG).show();
                }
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

    private interface StreamListener {
        void onDelta(String delta);
    }

    private String requestReply(StreamListener listener) throws Exception {
        cloudSaveWarning = "";
        JSONObject payload = new JSONObject().put("messages", history)
                .put("providerId", selectedProviderId).put("model", selectedModelId);
        if (!selectedImageAttachments.isEmpty()) {
            JSONArray images = new JSONArray();
            for (JSONObject image : selectedImageAttachments) images.put(new JSONObject(image.toString()));
            payload.put("imageAttachments", images);
        }
        boolean userMessageSaved = pendingUserMessageSavedToCloud;
        if (signedIn && history.length() > 0 && !pendingUserMessageSavedToCloud) {
            JSONObject latestUser = history.optJSONObject(history.length() - 1);
            if (latestUser != null && "user".equals(latestUser.optString("role"))) {
                try {
                    JSONObject saved = saveCloudMessage("user", latestUser.optString("content"), selectedModelId);
                    lastUserMessageId = saved.optJSONObject("message") == null
                            ? null : saved.optJSONObject("message").optString("id", null);
                    pendingUserMessageSavedToCloud = true;
                    userMessageSaved = true;
                } catch (Exception error) {
                    cloudSaveWarning = "AI reply can still be generated, but cloud history could not save the user message: " + safeMessage(error);
                }
            }
        }
        JSONObject response = requestStreaming("/api/chat/stream", payload, listener);
        if (generationCancelled) throw new java.io.IOException("Generation stopped.");
        String reply = response.optString("reply", "").trim();
        if (reply.isEmpty()) throw new java.io.IOException("The AI returned an empty response.");
        if (signedIn && userMessageSaved) {
            try {
                saveCloudMessage("assistant", reply, response.optString("model", selectedModelId));
            } catch (Exception error) {
                String warning = "AI reply generated, but cloud history could not save the assistant message: " + safeMessage(error);
                cloudSaveWarning = cloudSaveWarning.isEmpty() ? warning : cloudSaveWarning + " " + warning;
            }
        } else if (signedIn && !userMessageSaved) {
            String warning = "The AI reply is available here, but it was not added to cloud history because the user message was not saved.";
            cloudSaveWarning = cloudSaveWarning.isEmpty() ? warning : cloudSaveWarning + " " + warning;
        }
        return reply;
    }

    private JSONObject requestStreaming(String path, JSONObject payload, StreamListener listener) throws Exception {
        if (BuildConfig.API_BASE_URL.trim().isEmpty()) throw new java.io.IOException("Backend URL is not configured yet.");
        HttpURLConnection connection = null;
        try {
            URL url = new URL(BuildConfig.API_BASE_URL.replaceAll("/+$", "") + path);
            connection = (HttpURLConnection) url.openConnection();
            activeStreamConnection.set(connection);
            if (generationCancelled) throw new java.io.IOException("Generation stopped.");
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(120000);
            connection.setRequestProperty("Accept", "application/x-ndjson");
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setDoOutput(true);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            captureSessionCookie(connection, url);
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            if (stream == null) {
                if (status < 200 || status >= 300) throw new ApiException(status, "Server returned HTTP " + status + ".");
                throw new java.io.IOException("Server returned an empty streaming response.");
            }
            if (status < 200 || status >= 300) {
                StringBuilder errorText = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) errorText.append(line);
                }
                String message = "Server returned HTTP " + status + ".";
                try { message = new JSONObject(errorText.toString()).optString("error", message); }
                catch (org.json.JSONException ignored) { }
                throw new ApiException(status, message);
            }
            JSONObject completed = null;
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (generationCancelled) throw new java.io.IOException("Generation stopped.");
                    if (line.trim().isEmpty()) continue;
                    JSONObject event = new JSONObject(line);
                    if (event.has("delta")) {
                        String delta = event.optString("delta", "");
                        if (!delta.isEmpty() && listener != null) listener.onDelta(delta);
                    }
                    if (event.has("error")) throw new java.io.IOException(event.optString("error", "Streaming request failed."));
                    if (event.optBoolean("done", false)) completed = event;
                }
            }
            if (completed == null) throw new java.io.IOException("The AI stream ended before completion.");
            return completed;
        } finally {
            if (connection != null) {
                activeStreamConnection.compareAndSet(connection, null);
                connection.disconnect();
            }
        }
    }

    private void stopGeneration() {
        if (!generating) return;
        generationCancelled = true;
        sendButton.setEnabled(false);
        sendButton.setText("Stopping...");
        HttpURLConnection connection = activeStreamConnection.get();
        if (connection != null) connection.disconnect();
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
            captureSessionCookie(connection, url);
            if (status == 401 && path.equals("/api/auth/me")) clearStoredSessionCookie();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            if (stream == null) {
                if (status < 200 || status >= 300) throw new ApiException(status, "Server returned HTTP " + status + ".");
                throw new java.io.IOException("Server returned an empty response.");
            }
            StringBuilder responseText = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) responseText.append(line);
            }
            if (status < 200 || status >= 300) {
                String message = "Server returned HTTP " + status + ".";
                try {
                    JSONObject errorResponse = new JSONObject(responseText.toString());
                    message = errorResponse.optString("error", message);
                } catch (org.json.JSONException ignored) { }
                throw new ApiException(status, message);
            }
            return new JSONObject(responseText.toString());
        } finally {
            if (connection != null) connection.disconnect();
        }
    }


    private SecretKey getOrCreateSessionKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(SESSION_KEY_ALIAS)) return (SecretKey) keyStore.getKey(SESSION_KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(SESSION_KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }

    private void persistSessionCookie(String token) throws Exception {
        if (token == null || token.isEmpty()) return;
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSessionKey());
        byte[] encrypted = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] packed = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, packed, 0, iv.length);
        System.arraycopy(encrypted, 0, packed, iv.length, encrypted.length);
        getSharedPreferences(SESSION_PREFS, MODE_PRIVATE).edit()
                .putString(SESSION_BLOB_KEY, Base64.encodeToString(packed, Base64.NO_WRAP)).apply();
    }

    private String readPersistedSessionCookie() throws Exception {
        String encoded = getSharedPreferences(SESSION_PREFS, MODE_PRIVATE).getString(SESSION_BLOB_KEY, null);
        if (encoded == null || encoded.isEmpty()) return null;
        byte[] packed = Base64.decode(encoded, Base64.NO_WRAP);
        if (packed.length <= 12) throw new java.io.IOException("Stored session data is invalid.");
        byte[] iv = new byte[12];
        byte[] encrypted = new byte[packed.length - iv.length];
        System.arraycopy(packed, 0, iv, 0, iv.length);
        System.arraycopy(packed, iv.length, encrypted, 0, encrypted.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateSessionKey(), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
    }

    private URI backendUri() throws Exception {
        if (BuildConfig.API_BASE_URL.trim().isEmpty()) throw new java.io.IOException("Backend URL is not configured yet.");
        return new URL(BuildConfig.API_BASE_URL.replaceAll("/+$", "") + "/").toURI();
    }

    private void restoreSessionCookie() {
        try {
            String token = readPersistedSessionCookie();
            if (token == null || !token.matches("[A-Za-z0-9_-]{40,50}")) return;
            HttpCookie cookie = new HttpCookie("hira_session", token);
            cookie.setPath("/");
            cookie.setHttpOnly(true);
            cookie.setSecure("https".equalsIgnoreCase(backendUri().getScheme()));
            cookie.setMaxAge(7L * 24L * 60L * 60L);
            cookieManager.getCookieStore().add(backendUri(), cookie);
        } catch (Exception error) {
            clearStoredSessionCookie();
        }
    }

    private void captureSessionCookie(HttpURLConnection connection, URL url) {
        try {
            Map<String, List<String>> headers = connection.getHeaderFields();
            for (Map.Entry<String, List<String>> header : headers.entrySet()) {
                if (header.getKey() == null || !header.getKey().equalsIgnoreCase("Set-Cookie") || header.getValue() == null) continue;
                for (String rawCookie : header.getValue()) {
                    for (HttpCookie cookie : HttpCookie.parse(rawCookie)) {
                        if (!"hira_session".equals(cookie.getName())) continue;
                        if (cookie.getMaxAge() == 0 || cookie.getValue() == null || cookie.getValue().isEmpty()) {
                            clearStoredSessionCookie();
                        } else if (cookie.getValue().matches("[A-Za-z0-9_-]{40,50}")) {
                            cookie.setPath("/");
                            cookie.setHttpOnly(true);
                            cookieManager.getCookieStore().add(url.toURI(), cookie);
                            persistSessionCookie(cookie.getValue());
                        }
                    }
                }
            }
        } catch (Exception error) {
            // Keep the in-memory cookie for this app process if persistence is unavailable.
        }
    }

    private void clearStoredSessionCookie() {
        getSharedPreferences(SESSION_PREFS, MODE_PRIVATE).edit().remove(SESSION_BLOB_KEY).apply();
        if (cookieManager != null) {
            try {
                URI uri = backendUri();
                for (HttpCookie cookie : cookieManager.getCookieStore().get(uri)) {
                    if ("hira_session".equals(cookie.getName())) cookieManager.getCookieStore().remove(uri, cookie);
                }
            } catch (Exception ignored) { }
        }
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? "Request failed. Check your connection and backend settings." : message;
    }

    private TextView createBubble(String label, String text, boolean isUser) {
        return createBubble(label, text, isUser, null);
    }

    private TextView createBubble(String label, String text, boolean isUser, String createdAt) {
        TextView bubble = new TextView(this);
        String timestamp = formatMessageTimestamp(createdAt);
        bubble.setText(label + "\n" + text + "\n\n" + timestamp);
        bubble.setTextColor(getColor(isUser ? R.color.user_text : R.color.message_text));
        bubble.setTextSize(15);
        // Allow native Android text selection and the contextual Copy action.
        bubble.setTextIsSelectable(true);
        int pad = dp(14);
        bubble.setPadding(pad, dp(11), pad, dp(11));
        bubble.setBackgroundResource(isUser ? R.drawable.bg_user : R.drawable.bg_assistant);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                isUser ? (int) (getResources().getDisplayMetrics().widthPixels * 0.78f)
                        : (int) (getResources().getDisplayMetrics().widthPixels * 0.88f),
                LinearLayout.LayoutParams.WRAP_CONTENT);
        params.bottomMargin = dp(12);
        params.gravity = isUser ? android.view.Gravity.END : android.view.Gravity.START;
        bubble.setLayoutParams(params);
        return bubble;
    }

    private TextView addBubble(String label, String text, boolean isUser) {
        return addBubble(label, text, isUser, null);
    }

    private TextView addBubble(String label, String text, boolean isUser, String createdAt) {
        String dateKey = formatMessageDateKey(createdAt);
        if (dateKey != null && !dateKey.equals(lastRenderedDateKey)) {
            messageList.addView(createDateSeparator(createdAt));
            lastRenderedDateKey = dateKey;
        }
        TextView bubble = createBubble(label, text, isUser, createdAt);
        bubble.setTag(dateKey);
        messageList.addView(bubble);
        scrollToBottom();
        return bubble;
    }

    private TextView createDateSeparator(String createdAt) {
        TextView separator = new TextView(this);
        separator.setText(formatMessageDateLabel(createdAt));
        separator.setTextColor(getColor(R.color.message_text));
        separator.setTextSize(12);
        separator.setGravity(android.view.Gravity.CENTER);
        separator.setPadding(dp(8), dp(10), dp(8), dp(10));
        separator.setTag("date:" + formatMessageDateKey(createdAt));
        return separator;
    }

    private String formatMessageTimestamp(String createdAt) {
        Date date = parseMessageDate(createdAt);
        if (date == null) date = new Date();
        return new SimpleDateFormat("h:mm a", Locale.getDefault()).format(date);
    }

    private String formatMessageDateLabel(String createdAt) {
        Date date = parseMessageDate(createdAt);
        if (date == null) date = new Date();
        return new SimpleDateFormat("EEE, d MMM yyyy", Locale.getDefault()).format(date);
    }

    private String formatMessageDateKey(String createdAt) {
        Date date = parseMessageDate(createdAt);
        if (date == null) date = new Date();
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date);
    }

    private Date parseMessageDate(String value) {
        if (value == null || value.trim().isEmpty()) return null;
        String normalized = value.trim();
        String[] patterns = new String[]{
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'",
                "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
                "yyyy-MM-dd'T'HH:mm:ssXXX"
        };
        for (String pattern : patterns) {
            try {
                SimpleDateFormat parser = new SimpleDateFormat(pattern, Locale.US);
                parser.setLenient(false);
                if (pattern.endsWith("'Z'")) parser.setTimeZone(TimeZone.getTimeZone("UTC"));
                return parser.parse(normalized);
            } catch (Exception ignored) { }
        }
        return null;
    }

    private void addOlderMessagesButton() {
        olderMessagesButton = new Button(this);
        olderMessagesButton.setText("Load older messages");
        olderMessagesButton.setOnClickListener(view -> loadOlderCloudMessages());
        messageList.addView(olderMessagesButton, 0);
    }

    private void loadOlderCloudMessages() {
        if (!signedIn || conversationBusy || generating || !olderMessagesAvailable ||
                cloudConversationId == null || oldestMessageAt == null || oldestMessageId == null) return;
        final String conversationId = cloudConversationId;
        final String before = oldestMessageAt;
        final String beforeId = oldestMessageId;
        if (olderMessagesButton != null) olderMessagesButton.setEnabled(false);
        networkExecutor.execute(() -> {
            try {
                String url = "/api/conversations/" + conversationId + "/messages?limit=100&before=" +
                        java.net.URLEncoder.encode(before, "UTF-8") + "&beforeId=" + beforeId;
                JSONObject response = requestJson(url, "GET", null);
                JSONArray messages = response.optJSONArray("messages");
                if (messages == null) messages = new JSONArray();
                List<String[]> older = new ArrayList<>();
                JSONObject oldest = messages.length() > 0 ? messages.optJSONObject(0) : null;
                final String nextBefore = oldest == null ? null : oldest.optString("created_at", null);
                final String nextBeforeId = oldest == null ? null : oldest.optString("id", null);
                final boolean hasMore = response.optBoolean("hasMore", false);
                for (int i = 0; i < messages.length(); i++) {
                    JSONObject item = messages.optJSONObject(i);
                    if (item == null) continue;
                    String role = item.optString("role", "");
                    if (!"user".equals(role) && !"assistant".equals(role)) continue;
                    older.add(new String[]{"user".equals(role) ? "YOU" : "HIRA AI",
                            item.optString("content", ""), "user".equals(role) ? "1" : "0", item.optString("created_at", "")});
                }
                runOnUiThread(() -> {
                    if (!conversationId.equals(cloudConversationId)) return;
                    int insertAt = olderMessagesButton == null ? 0 : 1;
                    final int previousScrollY = messageScroll.getScrollY();
                    final int previousContentHeight = messageList.getHeight();
                    String previousDateKey = null;
                    for (String[] item : older) {
                        String dateKey = formatMessageDateKey(item[3]);
                        if (dateKey != null && !dateKey.equals(previousDateKey)) {
                            Object nextTag = insertAt < messageList.getChildCount()
                                    ? messageList.getChildAt(insertAt).getTag() : null;
                            if (!("date:" + dateKey).equals(nextTag)) {
                                messageList.addView(createDateSeparator(item[3]), insertAt++);
                            }
                            previousDateKey = dateKey;
                        }
                        TextView historicalBubble = createBubble(item[0], item[1], "1".equals(item[2]), item[3]);
                        historicalBubble.setTag(dateKey);
                        messageList.addView(historicalBubble, insertAt++);
                    }
                    if (!older.isEmpty()) {
                        JSONArray merged = new JSONArray();
                        for (String[] item : older) {
                            try { merged.put(new JSONObject().put("role", "1".equals(item[2]) ? "user" : "assistant").put("content", item[1])); }
                            catch (org.json.JSONException ignored) { }
                        }
                        synchronized (history) {
                            JSONArray current = new JSONArray();
                            for (int i = 0; i < history.length(); i++) current.put(history.optJSONObject(i));
                            while (history.length() > 0) history.remove(0);
                            for (int i = 0; i < merged.length(); i++) history.put(merged.optJSONObject(i));
                            for (int i = 0; i < current.length(); i++) history.put(current.optJSONObject(i));
                        }
                    }
                    oldestMessageAt = nextBefore;
                    oldestMessageId = nextBeforeId;
                    olderMessagesAvailable = hasMore && nextBefore != null && nextBeforeId != null;
                    if (olderMessagesButton != null) {
                        olderMessagesButton.setEnabled(true);
                        olderMessagesButton.setVisibility(olderMessagesAvailable ? View.VISIBLE : View.GONE);
                    }
                    messageList.post(() -> {
                        int addedHeight = messageList.getHeight() - previousContentHeight;
                        messageScroll.scrollTo(0, Math.max(0, previousScrollY + addedHeight));
                        updateScrollLatestButton();
                    });
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    if (olderMessagesButton != null) olderMessagesButton.setEnabled(true);
                    Toast.makeText(this, "Older messages unavailable: " + safeMessage(error), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void updateScrollLatestButton() {
        if (scrollLatestButton == null || messageScroll == null || messageList == null) return;
        int remaining = messageList.getBottom() - (messageScroll.getScrollY() + messageScroll.getHeight());
        scrollLatestButton.setVisibility(remaining > dp(120) ? View.VISIBLE : View.GONE);
    }

    private void scrollToBottom() {
        messageScroll.post(() -> {
            messageScroll.fullScroll(View.FOCUS_DOWN);
            if (scrollLatestButton != null) scrollLatestButton.setVisibility(View.GONE);
        });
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
