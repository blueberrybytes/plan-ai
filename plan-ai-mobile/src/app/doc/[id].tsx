import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Platform } from 'react-native';
import { Text, IconButton, useTheme, ActivityIndicator, Button, Snackbar } from 'react-native-paper';
import Markdown from 'react-native-markdown-display';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onMarkdownLinkPress } from '../../utils/openWebUrl';
import MermaidViewer from '../../components/MermaidViewer';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { DocDocumentResponse, HttpError } from '../../services/planAiApi';
import { documentToPdf } from '../../utils/docPdf';
import { reportUnexpected } from '../../utils/reportError';

const POLL_MS = 3000;

export default function DocDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api } = useAuth();

  const [doc, setDoc] = useState<DocDocumentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped by "Try again" to start the load over.
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Loads the document, and polls while the AI is still writing it. One
  // timer at a time, stopped when the screen closes.
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const data = await api.getDocument(id);
        if (cancelled) return;
        setDoc(data);
        setLoadError(null);
        setLoading(false);
        if (data.status === 'GENERATING') timer = setTimeout(load, POLL_MS);
      } catch (err) {
        if (cancelled) return;
        const status = err instanceof HttpError ? err.status : undefined;
        if (status !== 404 && status !== 403) reportUnexpected(err, 'documents', { op: 'load' });
        setLoadError(
          status === 404 || status === 403
            ? 'This document does not exist or you no longer have access to it.'
            : 'The document could not be loaded. Check the connection and try again.',
        );
        setLoading(false);
      }
    };

    setLoading(true);
    setLoadError(null);
    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, api, attempt]);

  const close = useCallback(() => {
    // Opened from a link with nothing behind it: go to the document list.
    if (router.canGoBack()) router.back();
    else router.replace('/(drawer)/docs' as Href);
  }, [router]);

  const exportPdf = async () => {
    if (!doc || exporting) return;
    setExporting(true);
    try {
      const uri = await documentToPdf(doc.title, doc.content);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: doc.title,
        });
      } else if (mounted.current) {
        setNotice('Sharing is not available on this device.');
      }
    } catch (err) {
      reportUnexpected(err, 'documents', { op: 'export_pdf' });
      if (mounted.current) setNotice('The PDF could not be created. Try again.');
    } finally {
      if (mounted.current) setExporting(false);
    }
  };

  const isGenerating = doc?.status === 'GENERATING';
  const canExport = !!doc && !isGenerating;

  const renderBody = () => {
    if (loading && !doc) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      );
    }
    if (loadError && !doc) {
      return (
        <View style={styles.center}>
          <Text variant="bodyLarge" style={[styles.message, { color: theme.colors.onSurfaceVariant }]}>
            {loadError}
          </Text>
          <Button mode="contained" onPress={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </View>
      );
    }
    if (isGenerating) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text variant="bodyLarge" style={[styles.message, { color: theme.colors.onSurfaceVariant }]}>
            The AI is still writing this document.
          </Text>
        </View>
      );
    }
    return (
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={{ paddingBottom: 32 + insets.bottom }}
      >
        <Markdown
          onLinkPress={onMarkdownLinkPress}
          rules={{
            fence: (node: any, children, parent, styles) => {
              if (node.sourceInfo === 'mermaid') {
                return <MermaidViewer key={node.key} code={node.content} />;
              }
              return (
                <View key={node.key} style={styles.fence}>
                  <Text style={[styles.code_block]}>{node.content}</Text>
                </View>
              );
            },
          }}
          style={{
            body: { color: theme.colors.onSurface, fontSize: 16, lineHeight: 24 },
            heading1: { color: theme.colors.primary, fontSize: 24, marginTop: 16, marginBottom: 8, fontWeight: 'bold' },
            heading2: { color: theme.colors.primary, fontSize: 20, marginTop: 16, marginBottom: 8, fontWeight: 'bold' },
            heading3: { color: theme.colors.primary, fontSize: 18, marginTop: 16, marginBottom: 8, fontWeight: 'bold' },
            bullet_list: { color: theme.colors.onSurface },
            ordered_list: { color: theme.colors.onSurface },
            link: { color: theme.colors.primary },
            code_inline: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurfaceVariant, padding: 4, borderRadius: 4, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
            code_block: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurfaceVariant, padding: 12, borderRadius: 8, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
            fence: { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurfaceVariant, padding: 12, borderRadius: 8, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
          }}
        >
          {doc?.content || '*This document is empty.*'}
        </Markdown>
      </ScrollView>
    );
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: Math.max(insets.top, 16) + 8 },
      ]}
    >
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text variant="headlineSmall" style={{ color: theme.colors.primary, fontWeight: 'bold' }} numberOfLines={2}>
            {doc ? doc.title : loadError ? 'Document' : 'Loading…'}
          </Text>
        </View>
        {canExport && (
          exporting ? (
            <ActivityIndicator style={styles.exporting} color={theme.colors.primary} />
          ) : (
            <IconButton
              icon="file-pdf-box"
              size={26}
              accessibilityLabel="Export as PDF"
              iconColor={theme.colors.onSurface}
              onPress={exportPdf}
            />
          )
        )}
        <IconButton
          icon="close"
          size={28}
          accessibilityLabel="Close"
          iconColor={theme.colors.onSurface}
          onPress={close}
        />
      </View>

      {renderBody()}

      <Snackbar visible={!!notice} onDismiss={() => setNotice(null)} duration={4000}>
        {notice ?? ''}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingLeft: 24,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  exporting: {
    marginHorizontal: 14,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  message: {
    marginTop: 16,
    marginBottom: 16,
    textAlign: 'center',
  },
  scrollArea: {
    flex: 1,
    paddingHorizontal: 24,
  },
});
