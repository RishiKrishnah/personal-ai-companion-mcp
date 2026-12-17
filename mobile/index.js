import { AppRegistry } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import App from './App';
import { name as appName } from './app.json';

messaging().setBackgroundMessageHandler(async (remoteMessage) => {
  // Incoming voice calls are surfaced by the native FirebaseMessagingService.
  // This handler intentionally does not create a duplicate notification.
  if (remoteMessage.data?.type === 'voice_call') return;
});

AppRegistry.registerComponent(appName, () => App);
