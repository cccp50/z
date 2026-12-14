import App from '@/components/klaster/App';
import { BootSplash } from '@/components/klaster/BootSplash';
import { DemoBanner } from '@/components/klaster/DemoBanner';
export default function Page() {
    return (<>
      <DemoBanner />
      <BootSplash />
      <App />
    </>);
}
