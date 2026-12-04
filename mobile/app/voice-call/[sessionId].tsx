import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { endVoiceCall, getVoiceSessions, type VoiceCallSession } from '../../lib/voice-calls';

export default function VoiceCallScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const [call, setCall] = useState<VoiceCallSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getVoiceSessions()
      .then(({ items }) => {
        if (active) setCall(items.find((item) => item.id === sessionId) || null);
      })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : 'Unable to load this call.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sessionId]);

  async function hangUp() {
    if (!sessionId || ending) return;
    setEnding(true);
    try {
      await endVoiceCall(sessionId);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to end the call.');
      setEnding(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Text style={styles.brand}>PERSONAL AI COMPANION</Text>
        <View style={styles.avatar}><Text style={styles.avatarText}>AI</Text></View>
        <Text style={styles.title}>{call?.title || 'Reminder call'}</Text>
        <Text style={styles.subtitle}>{loading ? 'Loading call…' : call ? 'Call accepted' : 'Call session unavailable'}</Text>
        {loading && <ActivityIndicator color="#9db7ff" style={{ marginTop: 18 }} />}
        {!loading && call && (
          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>Voice connection is the next setup step</Text>
            <Text style={styles.noticeText}>The incoming-call screen and secure session APIs are connected. Live microphone capture and speaker playback need the Android native audio module, which is not installed yet. No audio call is running at this stage.</Text>
          </View>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Pressable disabled={loading || ending || !call} onPress={hangUp} style={[styles.endButton, (loading || ending || !call) && { opacity: 0.55 }]}>
          <Text style={styles.endText}>{ending ? 'Ending…' : 'End call'}</Text>
        </Pressable>
        <Pressable onPress={() => router.replace('/')}><Text style={styles.back}>Back to reminders</Text></Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#101827' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  brand: { color: '#9db7ff', fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  avatar: { width: 112, height: 112, borderRadius: 56, backgroundColor: '#263c68', alignItems: 'center', justifyContent: 'center', marginTop: 48, marginBottom: 28 },
  avatarText: { color: '#fff', fontSize: 34, fontWeight: '800' },
  title: { color: '#fff', fontSize: 23, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#b7c4da', marginTop: 9, fontSize: 14 },
  notice: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 18, marginTop: 32, width: '100%' },
  noticeTitle: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 8 },
  noticeText: { color: '#c0cce0', fontSize: 13, lineHeight: 20 },
  error: { color: '#ff9d9d', marginTop: 18, textAlign: 'center' },
  endButton: { backgroundColor: '#d94b55', borderRadius: 28, paddingVertical: 15, paddingHorizontal: 42, marginTop: 36 },
  endText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  back: { color: '#9db7ff', marginTop: 24, fontWeight: '600' },
});
