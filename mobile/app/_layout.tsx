import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { supabase } from '../lib/supabase';

export default function RootLayout() {
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange(() => {});
    return () => listener.subscription.unsubscribe();
  }, []);

  return <>
    <StatusBar style="auto" />
    <Stack screenOptions={{ headerShown: false }} />
  </>;
}
