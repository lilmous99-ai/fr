import React, { useState, useEffect } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Onboarding from './components/Onboarding';
import Journaling from './components/Journaling';
import ChatSession from './components/ChatSession';
import FlashcardReview from './components/FlashcardReview';
import { enrichFlashcard } from './services/geminiService';
import { auth, saveUserProfile, getUserProfile, logoutUser } from './services/firebase';
import { onAuthStateChanged } from "firebase/auth";
import { AppSettings, JournalEntry, Flashcard, UserData, CompletedSession } from './types';

enum ViewState {
  Loading,
  Login,
  Dashboard,
  Settings,
  Journaling,
  Review,
  Flashcards
}

const LOCAL_STORAGE_KEY = 'journal_francais_local_data';

const App: React.FC = () => {
  const [viewState, setViewState] = useState<ViewState>(ViewState.Loading);
  const [userData, setUserData] = useState<UserData | null>(null);
  
  // Transient state for current session
  const [currentSettings, setCurrentSettings] = useState<AppSettings | null>(null);
  const [currentEntries, setCurrentEntries] = useState<JournalEntry[]>([]);
  const [dueCards, setDueCards] = useState<Flashcard[]>([]);

  // 1. Listen to Firebase Auth state changes + Check Local Storage
  useEffect(() => {
    // Check if we have a persisted local session first
    const local = localStorage.getItem(LOCAL_STORAGE_KEY);
    let isLocalSession = false;
    if (local) {
        try {
            const parsed = JSON.parse(local);
            if (parsed.id === 'local-user') {
                isLocalSession = true;
                setUserData(parsed);
                setViewState(ViewState.Dashboard);
            }
        } catch (e) {
            console.error("Invalid local storage");
        }
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // User is signed in via Firebase, fetch data from Firestore
        const profile = await getUserProfile(user.uid);
        
        if (profile) {
          setUserData(profile);
          setViewState(ViewState.Dashboard);
        } else {
          // New user (or anonymous) without profile yet
          const newUser: UserData = {
            id: user.uid,
            name: user.displayName || 'Invité',
            email: user.email || undefined,
            photoURL: user.photoURL || undefined,
            joinedAt: new Date().toISOString(),
            flashcards: [],
            history: []
          };
          setUserData(newUser);
          // Save the initial profile
          await saveUserProfile(newUser);
          setViewState(ViewState.Dashboard);
        }
      } else {
        // User is signed out from Firebase.
        // Check if we are currently in a valid local session.
        if (!isLocalSession) {
             // Re-check state because closure might be stale, but 'isLocalSession' var captures initial load.
             // Better to check the State setter or just check if userData is local.
             // Since we can't easily access current state inside this callback without refs,
             // we rely on the fact that if 'user' is null, we usually go to Login
             // UNLESS we explicitly set up a local user just now.
             
             // Let's do a runtime check of localStorage again to be safe
             const currentLocal = localStorage.getItem(LOCAL_STORAGE_KEY);
             if (currentLocal && JSON.parse(currentLocal).id === 'local-user') {
                 // Keep local user
                 const parsed = JSON.parse(currentLocal);
                 setUserData(parsed);
                 setViewState(ViewState.Dashboard);
             } else {
                 setUserData(null);
                 setViewState(ViewState.Login);
             }
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // 2. Save data to Firestore OR LocalStorage whenever userData changes
  useEffect(() => {
    if (userData && userData.id) {
      if (userData.id === 'local-user') {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(userData));
      } else {
          saveUserProfile(userData);
      }
    }
  }, [userData]);

  const handleLogout = async () => {
    if (userData?.id === 'local-user') {
        // Optional: Clear local storage or just session? 
        // Let's keep data but log out of view
        // localStorage.removeItem(LOCAL_STORAGE_KEY); // Uncomment to delete data on logout
        setUserData(null);
        setViewState(ViewState.Login);
    } else {
        await logoutUser();
    }
  };

  const handleLocalLogin = () => {
    try {
        const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (saved) {
            setUserData(JSON.parse(saved));
        } else {
            const newLocalUser: UserData = {
                id: 'local-user',
                name: 'Utilisateur Hors Ligne',
                joinedAt: new Date().toISOString(),
                flashcards: [],
                history: []
            };
            setUserData(newLocalUser);
        }
        setViewState(ViewState.Dashboard);
    } catch (e) {
        console.error("Local login error", e);
        const newLocalUser: UserData = {
            id: 'local-user',
            name: 'Utilisateur Hors Ligne',
            joinedAt: new Date().toISOString(),
            flashcards: [],
            history: []
        };
        setUserData(newLocalUser);
        setViewState(ViewState.Dashboard);
    }
  };

  const handleImportData = async (data: UserData) => {
    try {
      if (!data.id || !Array.isArray(data.history) || !Array.isArray(data.flashcards)) {
        alert("Fichier invalide (Invalid file format)");
        return;
      }
      // When importing, we keep the CURRENT user ID, but overwrite the data content
      if (userData) {
          const mergedData = {
              ...data,
              id: userData.id, // KEEP current auth ID (whether local or firebase)
              name: userData.name, // Keep current name
              email: userData.email // Keep current email
          };
          setUserData(mergedData);
          alert("Données importées avec succès !");
      }
    } catch (e) {
      console.error("Import failed", e);
      alert("Erreur lors de l'importation");
    }
  };

  const handleStartJournalConfig = () => {
    setViewState(ViewState.Settings);
  };

  const handleStartJournal = (settings: AppSettings) => {
    setCurrentSettings(settings);
    setViewState(ViewState.Journaling);
  };

  const handleStartFlashcards = () => {
    if (!userData) return;
    const now = Date.now();
    const due = userData.flashcards.filter(c => c.nextReview <= now);
    setDueCards(due);
    setViewState(ViewState.Flashcards);
  };

  const handleJournalComplete = (entries: JournalEntry[]) => {
    setCurrentEntries(entries);
    
    if (userData && currentSettings) {
       const newSession: CompletedSession = {
         id: Date.now().toString(),
         date: new Date().toISOString(),
         level: currentSettings.level,
         entries: entries
       };
       
       setUserData(prev => prev ? ({
         ...prev,
         history: [...prev.history, newSession]
       }) : null);
    }

    setViewState(ViewState.Review);
  };

  const handleAddFlashcard = async (card: Flashcard) => {
    // Optimistic update
    setUserData(prev => {
      if (!prev) return null;
      if (prev.flashcards.some(c => c.word === card.word)) return prev;
      
      const newCard: Flashcard = {
        ...card,
        addedAt: new Date().toISOString(),
        nextReview: Date.now(),
        interval: 0,
        easeFactor: 2.5,
        repetitions: 0
      };
      
      return {
        ...prev,
        flashcards: [...prev.flashcards, newCard]
      };
    });

    // Background Enrichment
    try {
      const enrichment = await enrichFlashcard(card.word, card.partOfSpeech);
      if (enrichment) {
        setUserData(prev => {
          if (!prev) return null;
          return {
            ...prev,
            flashcards: prev.flashcards.map(c => {
              if (c.word === card.word) {
                return { 
                  ...c, 
                  exampleSentence: enrichment.exampleSentence,
                  conjugation: enrichment.conjugation || undefined
                };
              }
              return c;
            })
          };
        });
      }
    } catch (e) {
      console.error("Failed to enrich flashcard", e);
    }
  };

  const handleReviewCard = (cardId: string, quality: number) => {
    setUserData(prev => {
      if (!prev) return null;
      
      const updatedCards = prev.flashcards.map(card => {
        if (card.id !== cardId) return card;

        let { interval, easeFactor, repetitions } = card;

        if (quality < 3) {
          repetitions = 0;
          interval = 0; 
        } else {
           if (repetitions === 0) {
             interval = 1;
           } else if (repetitions === 1) {
             interval = 6;
           } else {
             interval = Math.round(interval * easeFactor);
           }
           repetitions++;
           
           easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
           if (easeFactor < 1.3) easeFactor = 1.3;
        }

        const nextReview = Date.now() + (Math.max(interval, 0.001) * 24 * 60 * 60 * 1000);

        return {
          ...card,
          nextReview,
          interval,
          easeFactor,
          repetitions
        };
      });

      return {
        ...prev,
        flashcards: updatedCards
      };
    });
  };

  const handleReturnToDashboard = () => {
    setCurrentSettings(null);
    setCurrentEntries([]);
    setDueCards([]);
    setViewState(ViewState.Dashboard);
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-stone-800 font-sans selection:bg-indigo-100 selection:text-indigo-900">
      <main className="container mx-auto px-4 py-6 h-screen flex flex-col">
        
        {userData && viewState !== ViewState.Login && viewState !== ViewState.Flashcards && viewState !== ViewState.Loading && (
          <header className="flex items-center justify-between py-2 mb-2">
             <div 
               className="font-serif font-bold text-xl text-stone-400 tracking-wider cursor-pointer hover:text-stone-600 transition-colors"
               onClick={handleReturnToDashboard}
             >
               JOURNAL FRANÇAIS
             </div>
             
             {viewState !== ViewState.Dashboard && (
                <button 
                  onClick={handleReturnToDashboard}
                  className="text-sm font-medium text-stone-500 hover:text-indigo-600 flex items-center gap-1"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
                  </svg>
                  Tableau de bord
                </button>
             )}
          </header>
        )}

        <div className="flex-1 relative">
          {viewState === ViewState.Loading && (
             <div className="flex flex-col items-center justify-center h-full gap-4">
                <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                <p className="text-stone-400 font-serif animate-pulse">Chargement...</p>
             </div>
          )}

          {viewState === ViewState.Login && (
            <Login onBypassAuth={handleLocalLogin} />
          )}

          {viewState === ViewState.Dashboard && userData && (
            <Dashboard 
              userData={userData} 
              onStartNew={handleStartJournalConfig}
              onStartFlashcards={handleStartFlashcards}
              onLogout={handleLogout}
              onImport={handleImportData}
            />
          )}

          {viewState === ViewState.Flashcards && (
            <FlashcardReview 
              cards={dueCards} 
              onReview={handleReviewCard} 
              onClose={handleReturnToDashboard} 
            />
          )}

          {viewState === ViewState.Settings && (
            <Onboarding onStart={handleStartJournal} />
          )}

          {viewState === ViewState.Journaling && currentSettings && (
            <Journaling 
              settings={currentSettings} 
              onComplete={handleJournalComplete}
              onAddFlashcard={handleAddFlashcard}
            />
          )}

          {viewState === ViewState.Review && currentSettings && (
            <ChatSession 
              entries={currentEntries} 
              level={currentSettings.level} 
              onRestart={handleReturnToDashboard} 
            />
          )}
        </div>
      </main>
    </div>
  );
};

export default App;