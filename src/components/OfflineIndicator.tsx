import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="alert"
      className="shrink-0 w-full flex items-center justify-center gap-2 bg-amber-600 dark:bg-amber-700 px-4 py-2 text-xs font-medium text-white shadow-sm"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>No Internet Connection — please check your Wi-Fi or mobile data.</span>
    </div>
  );
}
