import React, { useEffect, useState } from "react";
import { Button, Dialog, HelperText, Portal, TextInput } from "react-native-paper";
import { useAuth } from "../context/AuthContext";
import { HttpError } from "../services/planAiApi";
import { reportUnexpected } from "../utils/reportError";

/**
 * Creates a project from the Projects screen. Before this the only way on
 * the phone was to ask the Assistant (test report of 2 December 2026).
 */
export function NewProjectDialog({
  visible,
  onDismiss,
  onCreated,
}: {
  visible: boolean;
  onDismiss: () => void;
  onCreated: () => void;
}) {
  const { api } = useAuth();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTitle("");
    setDescription("");
    setError(null);
  }, [visible]);

  const save = async () => {
    const name = title.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.createProject({
        title: name,
        description: description.trim() || undefined,
      });
      onCreated();
    } catch (err) {
      const status = err instanceof HttpError ? err.status : undefined;
      if (status !== 403) reportUnexpected(err, "projects", { op: "create" });
      setError(
        status === 403
          ? "You cannot create projects in this workspace."
          : "The project could not be created. Check the connection and try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={saving ? undefined : onDismiss}>
        <Dialog.Title>New project</Dialog.Title>
        <Dialog.Content style={{ gap: 12 }}>
          <TextInput
            mode="outlined"
            label="Name"
            value={title}
            onChangeText={setTitle}
            autoFocus
            maxLength={120}
            returnKeyType="next"
          />
          <TextInput
            mode="outlined"
            label="Description (optional)"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={500}
            style={{ maxHeight: 140 }}
          />
          {error ? (
            <HelperText type="error" visible>
              {error}
            </HelperText>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={saving}>
            Cancel
          </Button>
          <Button onPress={save} loading={saving} disabled={!title.trim() || saving}>
            Save
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
