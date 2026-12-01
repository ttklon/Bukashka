import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';

/**
 * Ошибка в одном экране не должна превращать сайт в белый лист.
 * Показываем понятный текст и кнопку перезагрузки, сохраняя шапку и навигацию.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; compact?: boolean }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui]', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const content = (
        <div className="empty errorScreen" role="alert">
          <TriangleAlert size={28} aria-hidden="true" color="var(--gold)" />
          <h2>Экран не загрузился</h2>
          <p>
            Данные и баланс в порядке — ошибка только в отрисовке. Обновите страницу: чаще всего помогает после
            обновления сайта.
          </p>
          <div className="errorScreenActions">
            <button className="btn btnPrimary" onClick={() => window.location.reload()}>
              <RefreshCw size={15} /> Обновить страницу
            </button>
            <a className="btn" href="/">
              На главную
            </a>
          </div>
          <small>{this.state.error.message}</small>
        </div>
    );
    return this.props.compact ? <div className="adminLazyError">{content}</div> : <div className="container page">{content}</div>;
  }
}
