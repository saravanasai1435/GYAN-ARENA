import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto flex items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-[0_8px_24px_rgba(0,36,43,0.12)] ${
            toast.type === 'success'
              ? 'bg-[#00242b] text-white dark:bg-[#0e3a43]'
              : toast.type === 'error'
                ? 'bg-[#ffdad6] text-[#93000a] dark:bg-[#4a1216] dark:text-[#ffdad6]'
                : 'bg-white dark:bg-[#0d212b] text-[#0b1c30] dark:text-[#eaf1ff]'
          }`}
        >
          {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#6bd8cb] shrink-0 mt-0.5" />}
          {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-[#ba1a1a] dark:text-[#ffb4ab] shrink-0 mt-0.5" />}
          {toast.type === 'info' && <Info className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb] shrink-0 mt-0.5" />}
          <span className="flex-1 text-xs sm:text-sm font-medium">{toast.text}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => removeToast(toast.id)}
            className={`transition-colors ${
              toast.type === 'success'
                ? 'text-[#a5cdd8] hover:text-white'
                : toast.type === 'error'
                  ? 'text-[#93000a]/70 hover:text-[#93000a] dark:text-[#ffdad6]/70'
                  : 'text-[#71787a] hover:text-[#0b1c30] dark:hover:text-white'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
