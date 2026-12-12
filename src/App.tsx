import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SiteHeader } from './components/SiteHeader';
import { SiteFooter } from './components/SiteFooter';
import { StickyBottomAd } from './components/AdSlot';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { GalleryViewPage } from './pages/GalleryViewPage';
import { ContactPage, PrivacyPolicyPage, TermsPage } from './pages/LegalPages';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('axiozent_pick_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('axiozent_pick_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col bg-[#F5F8FC] text-[#101E35] dark:bg-[#0B1425] dark:text-white">
        <SiteHeader />
        <div className="flex-1">
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/g/:slug" element={<GalleryViewPage />} />
              <Route path="/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
        </div>
        <SiteFooter darkMode={darkMode} onToggleDark={() => setDarkMode((d) => !d)} />
        <OfflineIndicator />
        <StickyBottomAd />
      </div>
    </BrowserRouter>
  );
}
