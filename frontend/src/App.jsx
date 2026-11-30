import { BrowserRouter, Route, Routes } from 'react-router';
import AppLayout from './components/AppLayout';
import { AuthProvider } from './context/AuthProvider';
import HomePage from './pages/homePage';
import KitchenPage from './pages/kitchenPage';
import PantryPage from './pages/pantryPage';
import RecipesPage from './pages/recipesPage';
import AdminPage from './pages/adminPage';
import NotFoundPage from './pages/notFoundPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="kitchen" element={<KitchenPage />} />
        <Route path="pantry" element={<PantryPage />} />
        <Route path="recipes" element={<RecipesPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
