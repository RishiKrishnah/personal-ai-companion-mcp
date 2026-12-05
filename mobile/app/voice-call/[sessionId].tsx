import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAudioStream, requestRecordingPermissionsAsync } from 'expo-audio';
import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  endVoiceCall,
  getGeminiLiveCredential,
  getVoiceSessions,
  type VoiceCallSession
} from '../../lib/voice-calls';
import type { GeminiLiveConnection as GeminiLiveConnectionType } from '../../lib/gemini-live-audio';

export default function VoiceCallScreen() {
  const isExpoGo = Constants.executionEnvironment === 'storeClient';
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const [call, setCall] = useState<VoiceCallSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [ending, setEnding] = useState(false);
  const [status, setStatus] = useState('Preparing your call…');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');
  const [playbackSpeed, setPlaybackSpeed] = useState(0.8);
  const [pitchSemitones, setPitchSemitones] = useState(-12);
  const connectionRef = useRef<GeminiLiveConnectionType | null>(null);
  const mountedRef = useRef(true);
  const [voiceName, setVoiceName] = useState('Aoede');
  const voiceOptions = [
    { name: 'Aoede', style: 'Breezy' }, { name: 'Kore', style: 'Firm' },
    { name: 'Puck', style: 'Upbeat' }, { name: 'Charon', style: 'Informative' },
    { name: 'Fenrir', style: 'Excitable' }, { name: 'Leda', style: 'Youthful' },
    { name: 'Zephyr', style: 'Bright' }, { name: 'Orus', style: 'Firm' },
    { name: 'Callirrhoe', style: 'Easy-going' }, { name: 'Autonoe', style: 'Bright' },
    { name: 'Enceladus', style: 'Breathy' }, { name: 'Iapetus', style: 'Clear' },
    { name: 'Umbriel', style: 'Easy-going' }, { name: 'Algieba', style: 'Smooth' },
    { name: 'Despina', style: 'Smooth' }, { name: 'Erinome', style: 'Clear' },
    { name: 'Algenib', style: 'Gravelly' }, { name: 'Rasalgethi', style: 'Informative' },
    { name: 'Laomedeia', style: 'Upbeat' }, { name: 'Achernar', style: 'Soft' },
    { name: 'Alnilam', style: 'Firm' }, { name: 'Schedar', style: 'Even' },
    { name: 'Gacrux', style: 'Mature' }, { name: 'Pulcherrima', style: 'Forward' },
    { name: 'Achird', style: 'Friendly' }, { name: 'Zubenelgenubi', style: 'Casual' },
    { name: 'Vindemiatrix', style: 'Gentle' }, { name: 'Sadachbia', style: 'Lively' },
    { name: 'Sadaltager', style: 'Knowledgeable' }, { name: 'Sulafat', style: 'Warm' },
  ];

  const onMicrophoneBuffer = useCallback((buffer: { data: ArrayBuffer; sampleRate: number }) => {
    connectionRef.current?.sendMicrophoneBuffer(buffer.data, buffer.sampleRate);
  }, []);

  const audioStream = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer: onMicrophoneBuffer
  });

  useEffect(() => {
    mountedRef.current = true;
    getVoiceSessions()
      .then(({ items }) => {
        if (mountedRef.current) setCall(items.find((item) => item.id === sessionId) || null);
      })
      .catch((e) => { if (mountedRef.current) setError(e instanceof Error ? e.message : 'Unable to load this call.'); })
      .finally(() => { if (mountedRef.current) setLoading(false); });
    return () => {
      mountedRef.current = false;
      audioStream.stream.stop();
      void connectionRef.current?.close();
      connectionRef.current = null;
    };
  }, [sessionId]);

  function changePlaybackSpeed(speed: number) {
    const clampedSpeed = Math.max(0.3, Math.min(1.1, Math.round(speed * 10) / 10));
    setPlaybackSpeed(clampedSpeed);
    connectionRef.current?.setPlaybackSpeed(clampedSpeed);
  }

  function changePitch(semitones: number) {
    const clampedPitch = Math.max(-15, Math.min(-10, semitones));
    setPitchSemitones(clampedPitch);
    connectionRef.current?.setPitch(clampedPitch);
  }

  async function connectAudio() {
    const { GeminiLiveConnection } = await import('../../lib/gemini-live-audio');
    if (isExpoGo) {
      setError('Gemini Live audio requires an Android development build. Other app features are available in Expo Go.');
      return;
    }
    if (!sessionId || connecting || connected) return;
    setConnecting(true);
    setError('');
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Microphone permission is required for a voice call.');
      const credential = await getGeminiLiveCredential(sessionId, voiceName);
      const connection = new GeminiLiveConnection({
        onStatus: (nextStatus, detail) => {
          if (!mountedRef.current) return;
          setStatus(detail || nextStatus);
          if (nextStatus === 'error') setError(detail || 'Audio connection failed.');
        },
        onText: (text) => {
          if (mountedRef.current) setTranscript((current) => (current + ' ' + text).trim().slice(-1200));
        },
        onReady: () => {
          if (mountedRef.current) {
            setConnected(true);
            setConnecting(false);
            void audioStream.stream.start().catch((e) => {
              setError(e instanceof Error ? e.message : 'Unable to start microphone capture.');
            });
          }
        }
      });
      connection.setPlaybackSpeed(playbackSpeed);
      connectionRef.current = connection;
      await connection.connect(credential);
    } catch (e) {
      await connectionRef.current?.close();
      connectionRef.current = null;
      setConnecting(false);
      setError(e instanceof Error ? e.message : 'Unable to connect to Gemini Live.');
    }
  }

  async function hangUp() {
    if (!sessionId || ending) return;
    setEnding(true);
    setStatus('Ending call…');
    try {
      audioStream.stream.stop();
      await connectionRef.current?.close();
      connectionRef.current = null;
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
        <Text style={styles.subtitle}>{loading ? 'Loading call…' : call ? status : 'Call session unavailable'}</Text>
        {(loading || connecting) && <ActivityIndicator color="#9db7ff" style={{ marginTop: 18 }} />}
        {!loading && call && (
          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>{connected ? 'Gemini Live connected' : 'Private in-app voice call'}</Text>
            <Text style={styles.noticeText}>
              {connected
                ? 'Your microphone is streaming to Gemini Live. Speak naturally. The assistant is configured to finish speaking without being cut off by microphone activity.'
                : 'Connect to start a live audio session. Microphone access is requested only when you tap Connect.'}
            </Text>
            {!!transcript && <Text style={styles.transcript}>{transcript}</Text>}
          </View>
        )}
        {connected && (
          <View style={styles.speedPanel}>
            <Text style={styles.speedTitle}>AI speech speed</Text>
            <Text style={styles.speedValue}>{playbackSpeed.toFixed(1)}×</Text>
            <View style={styles.speedControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease speech speed"
                onPress={() => changePlaybackSpeed(playbackSpeed - 0.1)}
                disabled={playbackSpeed <= 0.3}
                style={[styles.speedAdjustButton, playbackSpeed <= 0.3 && styles.speedAdjustButtonDisabled]}
              >
                <Text style={styles.speedAdjustText}>−</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase speech speed"
                onPress={() => changePlaybackSpeed(playbackSpeed + 0.1)}
                disabled={playbackSpeed >= 1.1}
                style={[styles.speedAdjustButton, playbackSpeed >= 1.1 && styles.speedAdjustButtonDisabled]}
              >
                <Text style={styles.speedAdjustText}>+</Text>
              </Pressable>
            </View>
            <View style={styles.speedPresets}>
              {[0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1].map((speed) => (
                <Pressable
                  key={speed}
                  accessibilityRole="button"
                  accessibilityLabel={"Set speech speed to " + speed + " times"}
                  accessibilityState={{ selected: playbackSpeed === speed }}
                  onPress={() => changePlaybackSpeed(speed)}
                  style={[styles.speedPreset, playbackSpeed === speed && styles.speedPresetActive]}
                >
                  <Text style={[styles.speedPresetText, playbackSpeed === speed && styles.speedPresetTextActive]}>
                    {speed.toFixed(1)}×
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.speedHint}>Changes playback tempo while pitch correction is enabled.</Text>
            <View style={styles.pitchDivider} />
            <Text style={styles.speedTitle}>AI voice</Text>
            <Text style={styles.speedValue}>{voiceName}</Text>
            <Text style={styles.speedHint}>Choose a named Gemini voice before connecting.</Text>
            <ScrollView style={styles.voiceList} nestedScrollEnabled>
              <View style={styles.speedPresets}>
                {voiceOptions.map((voice) => (
                  <Pressable
                    key={voice.name}
                    accessibilityRole="button"
                    accessibilityLabel={'Select ' + voice.name + ' voice, ' + voice.style}
                    accessibilityState={{ selected: voiceName === voice.name }}
                    disabled={connected}
                    onPress={() => setVoiceName(voice.name)}
                    style={[styles.voicePreset, voiceName === voice.name && styles.speedPresetActive, connected && styles.speedAdjustButtonDisabled]}
                  >
                    <Text style={[styles.speedPresetText, voiceName === voice.name && styles.speedPresetTextActive]}>
                      {voice.name} · {voice.style}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
            <Text style={styles.speedHint}>{connected ? 'End this call to change the voice.' : 'Voice is fixed for each call session.'}</Text>
          </View>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        {!connected && !isExpoGo && (
          <Pressable disabled={loading || connecting || !call} onPress={connectAudio} style={[styles.connectButton, (loading || connecting || !call) && { opacity: 0.55 }]}>
            <Text style={styles.connectText}>{connecting ? 'Connecting…' : 'Connect audio'}</Text>
          </Pressable>
        )}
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
  subtitle: { color: '#b7c4da', marginTop: 9, fontSize: 14, textAlign: 'center' },
  notice: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 18, marginTop: 32, width: '100%' },
  noticeTitle: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 8 },
  noticeText: { color: '#c0cce0', fontSize: 13, lineHeight: 20 },
  transcript: { color: '#9db7ff', fontSize: 12, lineHeight: 18, marginTop: 12 },
  speedPanel: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 14, marginTop: 14, width: '100%', alignItems: 'center' },
  speedTitle: { color: '#fff', fontWeight: '700', fontSize: 14 },
  speedValue: { color: '#9db7ff', fontSize: 25, fontWeight: '800', marginVertical: 5 },
  speedControls: { flexDirection: 'row', gap: 16, marginBottom: 10 },
  speedAdjustButton: { backgroundColor: '#2d68cf', width: 42, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  speedAdjustButtonDisabled: { opacity: 0.4 },
  speedAdjustText: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 26 },
  speedPresets: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  speedPreset: { backgroundColor: '#263c55', paddingVertical: 7, paddingHorizontal: 9, borderRadius: 8 },
  speedPresetActive: { backgroundColor: '#2d68cf' },
  speedPresetText: { color: '#c0cce0', fontSize: 11, fontWeight: '600' },
  speedPresetTextActive: { color: '#fff' },
  speedHint: { color: '#91a3bd', fontSize: 10, textAlign: 'center', marginTop: 8 },
  pitchDivider: { height: 1, alignSelf: 'stretch', backgroundColor: '#34445b', marginVertical: 14 },
  voiceList: { maxHeight: 150, width: '100%', marginTop: 8 },
  voicePreset: { backgroundColor: '#263c55', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, margin: 3 },
  error: { color: '#ff9d9d', marginTop: 18, textAlign: 'center' },
  connectButton: { backgroundColor: '#2d68cf', borderRadius: 28, paddingVertical: 15, paddingHorizontal: 42, marginTop: 30 },
  connectText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  endButton: { backgroundColor: '#d94b55', borderRadius: 28, paddingVertical: 15, paddingHorizontal: 42, marginTop: 14 },
  endText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  back: { color: '#9db7ff', marginTop: 24, fontWeight: '600' },
});
