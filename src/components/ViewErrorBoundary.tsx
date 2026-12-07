import React from 'react';
import { AlertTriangle, RotateCcw, ArrowLeft } from 'lucide-react';

export interface ViewErrorBoundaryProps {
  children: React.ReactNode;
  sectionName?: string;
  onBackToList?: () => void;
  onRetry?: () => void;
}

interface ViewErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ViewErrorBoundary extends React.Component<
  ViewErrorBoundaryProps,
  ViewErrorBoundaryState
> {
  constructor(props: ViewErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ViewErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado al renderizar la vista.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ViewErrorBoundary]', error, info);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onRetry?.();
  };

  handleBackToList = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onBackToList?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { sectionName } = this.props;

    return (
      <div
        role="alert"
        aria-live="assertive"
        style={{
          maxWidth: '520px',
          margin: '32px auto',
          padding: '24px',
          borderRadius: '16px',
          background: 'var(--bg-surface, #ffffff)',
          border: '1px solid var(--border, #e2e8f0)',
          boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(15, 23, 42, 0.08))',
          textAlign: 'center',
          color: 'var(--text-main, #0f172a)',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '48px',
            height: '48px',
            borderRadius: '12px',
            background: 'var(--danger-soft, rgba(239, 68, 68, 0.12))',
            color: 'var(--danger, #dc2626)',
            marginBottom: '12px',
          }}
        >
          <AlertTriangle size={24} aria-hidden="true" />
        </div>

        <h2
          style={{
            margin: '0 0 8px',
            fontSize: '18px',
            fontWeight: 700,
            color: 'var(--text-main, #0f172a)',
          }}
        >
          Ocurrió un error al cargar esta sección
        </h2>

        <p
          style={{
            margin: '0 0 18px',
            fontSize: '14px',
            lineHeight: 1.5,
            color: 'var(--text-secondary, #475569)',
          }}
        >
          {sectionName
            ? `No se pudo mostrar "${sectionName}" correctamente (${this.state.errorMessage}).`
            : `Se produjo un inconveniente inesperado (${this.state.errorMessage}).`}
        </p>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            justifyContent: 'center',
          }}
        >
          <button
            type="button"
            className="btn btn-primary"
            onClick={this.handleRetry}
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span>Reintentar</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={this.handleBackToList}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Volver a Lista</span>
          </button>
        </div>
      </div>
    );
  }
}
