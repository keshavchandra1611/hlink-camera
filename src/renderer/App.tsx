import { CameraProvider } from './CameraContext';
import { Header } from './components/Header';
import { BluetoothPanel } from './components/BluetoothPanel';
import { WifiSetupPanel } from './components/WifiSetupPanel';
import { DiscoveryPanel } from './components/DiscoveryPanel';
import { LivePanel } from './components/LivePanel';
import { SettingsPanel } from './components/SettingsPanel';

export function App() {
  return (
    <CameraProvider>
      <Header />
      <main>
        <BluetoothPanel />
        <WifiSetupPanel />
        <DiscoveryPanel />
        <SettingsPanel />
        <LivePanel />
      </main>
    </CameraProvider>
  );
}
