import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, RotateCcw } from 'lucide-react';

type Props = { children: ReactNode; /** fecha a tela com defeito (player, ficha) */ onBack?: () => void; /** muda → tenta de novo */ resetKey?: unknown; label?: string };
type State = { err: Error | null; key: unknown };

/**
 * Se uma tela quebrar (erro de código, arquivo velho depois de uma atualização do site…), mostra um aviso com "Voltar"
 * em vez de deixar a página em branco — assim não é preciso recarregar o site.
 */
export class Boundary extends Component<Props, State> {
  state: State = { err: null, key: this.props.resetKey };
  static getDerivedStateFromError(err: Error): Partial<State> { return { err }; }
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null { return p.resetKey !== s.key ? { err: null, key: p.resetKey } : null; }
  componentDidCatch(err: Error, info: ErrorInfo) { console.error('[Nexora]', err, info.componentStack); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    const overlay = !!this.props.onBack;
    return (
      <div className={overlay ? 'boundary overlay' : 'boundary'} role="alert">
        <AlertCircle size={30} />
        <b>{this.props.label || 'Algo deu errado nesta tela'}</b>
        <p>{err.message || 'Erro inesperado.'}</p>
        <div className="btns">
          {this.props.onBack && <button className="btn primary" onClick={this.props.onBack}><ArrowLeft size={16} /> Voltar</button>}
          <button className="btn" onClick={() => this.setState({ err: null })}><RotateCcw size={16} /> Tentar de novo</button>
          <button className="btn ghost" onClick={() => location.reload()}>Recarregar o site</button>
        </div>
      </div>
    );
  }
}
