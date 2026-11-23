type AppState = {
  user: { id: number; name: string; email: string } | null;
  theme: 'light' | 'dark';
  sidebarOpen: boolean;
};

type Listener = (state: AppState) => void;

class AppStore {
  private state: AppState = {
    user: null,
    theme: 'light',
    sidebarOpen: true
  };

  private listeners = new Set<Listener>();

  getState(): AppState {
    return this.state;
  }

  setState(newState: Partial<AppState>): void {
    this.state = { ...this.state, ...newState };
    this.listeners.forEach((listener) => listener(this.state));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const store = new AppStore();
