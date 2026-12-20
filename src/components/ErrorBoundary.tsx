import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'حدث خطأ غير متوقع.' };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#F6F7F5] px-6 text-[#14201C]"
        >
          <div className="max-w-md w-full bg-white border border-[#E2E5E1] rounded-xl p-8 text-center">
            <h1 className="font-display text-2xl font-bold mb-3">حدث خطأ في عرض الصفحة</h1>
            <p className="text-sm text-[#55635D] mb-6 leading-relaxed">
              واجهنا مشكلة مؤقتة أثناء التحميل. يمكنك إعادة تحميل الصفحة للمتابعة.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-medium bg-[#0F5A42] text-white rounded-lg hover:bg-[#0B4533] transition-colors cursor-pointer"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
