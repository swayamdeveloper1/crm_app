import { AuthProvider } from './app/providers';
import { AppRouter } from './app/router';
import { ThemeProvider } from './app/theme';

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
