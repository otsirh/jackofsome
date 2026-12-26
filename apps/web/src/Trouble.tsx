import { direction, Trouble, useLang, type TroubleProps } from '@jackofsome/kit';
import { Component, startTransition, type ReactNode } from 'react';

/** What went wrong, in place of a page or of a part of it. */
export function TroublePage(props: TroubleProps) {
  const lang = useLang();
  return <main className="shell-message shell-trouble" lang={lang} dir={direction(lang)}><Trouble {...props} /></main>;
}

interface SafeProps {
  children: ReactNode;
  /** Stands above the message, where it takes the place of the whole page. */
  header?: (reset: () => void) => ReactNode;
}

/** Catches whatever goes wrong inside it, says so, and goes on from there as soon as that is possible. */
export class Safe extends Component<SafeProps, { caught: { error: unknown } | null }> {
  state: { caught: { error: unknown } | null } = { caught: null };

  static getDerivedStateFromError(error: unknown) {
    return { caught: { error } };
  }

  // The message stays on the screen until there is something to show in its place.
  reset = () => startTransition(() => this.setState({ caught: null }));

  render() {
    const { caught } = this.state;
    if (!caught) return this.props.children;
    return (
      <>
        {this.props.header?.(this.reset)}
        <TroublePage error={caught.error} onArrived={this.reset} />
      </>
    );
  }
}
