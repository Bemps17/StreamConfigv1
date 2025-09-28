// ========================================
// StreamConfig - Application principale
// ========================================

import { StateManager } from './modules/state-manager.js';
import { Router } from './modules/router.js';
import { ModuleLoader } from './modules/module-loader.js';
import { ThemeManager } from './modules/theme-manager.js';
import { NotificationManager } from './modules/notification-manager.js';
import { ConfigurationWizard } from './modules/configuration-wizard.js';
import { PerformanceMonitor } from './modules/performance-monitor.js';

/**
 * Classe principale de l'application
 * Gère l'initialisation et l'orchestration de tous les modules
 */
class StreamConfigApp {
  constructor() {
    // Initialise les gestionnaires principaux
    this.state = new StateManager(this.getInitialState());
    this.router = new Router();
    this.moduleLoader = new ModuleLoader();
    this.themeManager = new ThemeManager();
    this.notificationManager = new NotificationManager();
    this.configWizard = null;
    this.performanceMonitor = new PerformanceMonitor();
    
    // Bind des méthodes pour préserver le contexte
    this.handleStartConfiguration = this.handleStartConfiguration.bind(this);
    this.handleNavigation = this.handleNavigation.bind(this);
    this.handleResize = this.handleResize.bind(this);
  }

  /**
   * État initial de l'application
   * Contient toutes les données nécessaires au fonctionnement
   */
  getInitialState() {
    return {
      user: {
        isAuthenticated: false,
        preferences: {
          theme: 'auto',
          experienceLevel: null,
          streamingGoals: []
        },
        hardware: {
          cpu: null,
          gpu: null,
          ram: null,
          storage: null,
          network: {
            download: null,
            upload: null,
            latency: null
          }
        }
      },
      configuration: {
        currentStep: 1,
        objectives: {
          streamType: null,
          experienceLevel: null,
          budget: 500
        },
        detectedHardware: {},
        recommendations: [],
        generatedConfigs: []
      },
      ui: {
        isLoading: false,
        mobileMenuOpen: false,
        activeToasts: []
      }
    };
  }

  /**
   * Initialise l'application au chargement de la page
   */
  async init() {
    try {
      // Démarre le monitoring de performance
      this.performanceMonitor.start();
      
      // Initialise le thème
      this.themeManager.init();
      
      // Configure les event listeners globaux
      this.setupEventListeners();
      
      // Configure le routeur
      this.setupRouter();
      
      // Charge les modules critiques
      await this.loadCriticalModules();
      
      // Restaure l'état depuis le localStorage si disponible
      this.restoreState();
      
      // Initialise les composants UI
      this.initializeUI();
      
      // Précharge les ressources non critiques
      this.preloadResources();
      
      // Marque l'application comme prête
      document.body.classList.add('app-ready');
      
      // Log les métriques de performance
      this.performanceMonitor.logMetrics('app-init');
      
    } catch (error) {
      console.error('Erreur lors de l\'initialisation:', error);
      this.handleInitError(error);
    }
  }

  /**
   * Configure les écouteurs d'événements globaux
   */
  setupEventListeners() {
    // Bouton de démarrage de configuration
    const startBtn = document.getElementById('start-config');
    if (startBtn) {
      startBtn.addEventListener('click', this.handleStartConfiguration);
    }
    
    // Navigation principale
    document.querySelectorAll('.nav-link').forEach(link => {
      link.addEventListener('click', this.handleNavigation);
    });
    
    // Menu mobile
    const mobileToggle = document.querySelector('.mobile-menu-toggle');
    if (mobileToggle) {
      mobileToggle.addEventListener('click', () => this.toggleMobileMenu());
    }
    
    // Gestion du redimensionnement
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(this.handleResize, 250);
    });
    
    // Gestion de la visibilité de la page
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.onPageHidden();
      } else {
        this.onPageVisible();
      }
    });
    
    // Interception des erreurs globales
    window.addEventListener('error', (event) => {
      this.handleGlobalError(event.error);
    });
    
    // Gestion de la navigation offline/online
    window.addEventListener('online', () => this.handleOnline());
    window.addEventListener('offline', () => this.handleOffline());
  }

  /**
   * Configure le système de routage
   */
  setupRouter() {
    // Route principale - Configurateur
    this.router.addRoute('/', () => {
      this.showSection('configurator');
    });
    
    // Route guides
    this.router.addRoute('/guides', async () => {
      await this.loadModule('guides');
      this.showSection('guides');
    });
    
    // Route communauté
    this.router.addRoute('/community', async () => {
      await this.loadModule('community');
      this.showSection('community');
    });
    
    // Route profil utilisateur
    this.router.addRoute('/profile', async () => {
      if (!this.state.user.isAuthenticated) {
        this.router.navigate('/login');
        return;
      }
      await this.loadModule('profile');
      this.showSection('profile');
    });
    
    // Initialise le routeur
    this.router.init();
  }

  /**
   * Charge les modules critiques au démarrage
   */
  async loadCriticalModules() {
    // Ces modules sont essentiels pour le fonctionnement de base
    const criticalModules = [
      'hardware-database',
      'compatibility-checker',
      'recommendation-engine'
    ];
    
    const loadPromises = criticalModules.map(module => 
      this.moduleLoader.load(module).catch(err => {
        console.error(`Échec du chargement du module ${module}:`, err);
        return null;
      })
    );
    
    const modules = await Promise.all(loadPromises);
    
    // Vérifie que tous les modules critiques sont chargés
    const failedModules = modules.filter(m => m === null);
    if (failedModules.length > 0) {
      throw new Error('Modules critiques manquants');
    }
  }

  /**
   * Restaure l'état de l'application depuis le stockage local
   */
  restoreState() {
    try {
      const savedState = localStorage.getItem('streamconfig-state');
      if (savedState) {
        const parsed = JSON.parse(savedState);
        // Fusionne uniquement certaines parties de l'état
        this.state.state.user.preferences = {
          ...this.state.state.user.preferences,
          ...parsed.user?.preferences
        };
        
        // Restaure la configuration si elle est récente (moins de 24h)
        const stateAge = Date.now() - (parsed.timestamp || 0);
        if (stateAge < 24 * 60 * 60 * 1000 && parsed.configuration) {
          this.state.state.configuration = {
            ...this.state.state.configuration,
            ...parsed.configuration
          };
        }
      }
    } catch (error) {
      console.warn('Impossible de restaurer l\'état:', error);
    }
  }

  /**
   * Sauvegarde l'état actuel dans le stockage local
   */
  saveState() {
    try {
      const stateToSave = {
        timestamp: Date.now(),
        user: {
          preferences: this.state.state.user.preferences
        },
        configuration: this.state.state.configuration
      };
      localStorage.setItem('streamconfig-state', JSON.stringify(stateToSave));
    } catch (error) {
      console.warn('Impossible de sauvegarder l\'état:', error);
    }
  }

  /**
   * Initialise les composants UI
   */
  initializeUI() {
    // Animation du hero au chargement
    const heroElements = document.querySelectorAll('.hero-content > *');
    heroElements.forEach((el, index) => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(20px)';
      setTimeout(() => {
        el.style.transition = 'all 0.6s ease-out';
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      }, index * 100);
    });
    
    // Initialise les tooltips
    this.initTooltips();
    
    // Configure l'auto-complétion pour les champs de recherche
    this.setupAutocomplete();
    
    // Active les animations au scroll
    this.setupScrollAnimations();
  }

  /**
   * Démarre le processus de configuration
   */
  async handleStartConfiguration(event) {
    event.preventDefault();
    
    // Affiche le loader
    this.setLoading(true);
    
    try {
      // Charge le module de configuration si nécessaire
      if (!this.configWizard) {
        const ConfigModule = await this.moduleLoader.load('configuration-wizard');
        this.configWizard = new ConfigModule.ConfigurationWizard(this.state);
      }
      
      // Scroll vers la section configurateur
      const configSection = document.getElementById('configurator');
      if (configSection) {
        configSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      
      // Initialise le wizard
      await this.configWizard.start();
      
      // Met à jour l'interface
      this.updateProgressIndicator(1);
      
      // Sauvegarde l'état
      this.saveState();
      
    } catch (error) {
      console.error('Erreur lors du démarrage de la configuration:', error);
      this.notificationManager.error(
        'Erreur',
        'Impossible de démarrer la configuration. Veuillez réessayer.'
      );
    } finally {
      this.setLoading(false);
    }
  }

  /**
   * Gère la navigation entre les sections
   */
  handleNavigation(event) {
    event.preventDefault();
    const target = event.target.closest('.nav-link');
    if (!target) return;
    
    const href = target.getAttribute('href');
    if (href && href.startsWith('#')) {
      // Navigation interne
      const section = document.querySelector(href);
      if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        
        // Met à jour l'état actif de la navigation
        document.querySelectorAll('.nav-link').forEach(link => {
          link.classList.remove('active');
        });
        target.classList.add('active');
      }
    } else if (href) {
      // Navigation avec le routeur
      this.router.navigate(href);
    }
  }

  /**
   * Met à jour l'indicateur de progression
   */
  updateProgressIndicator(step) {
    // Met à jour l'état
    this.state.state.configuration.currentStep = step;
    
    // Met à jour l'UI
    const progressBar = document.querySelector('.progress-fill');
    const progressSteps = document.querySelectorAll('.progress-step');
    
    if (progressBar) {
      progressBar.style.width = `${(step / 5) * 100}%`;
    }
    
    progressSteps.forEach((stepEl, index) => {
      if (index < step) {
        stepEl.classList.add('active');
      } else {
        stepEl.classList.remove('active');
      }
    });
    
    // Met à jour l'accessibilité
    const progressIndicator = document.querySelector('.progress-indicator');
    if (progressIndicator) {
      progressIndicator.setAttribute('aria-valuenow', step);
    }
  }

  /**
   * Gère le basculement du menu mobile
   */
  toggleMobileMenu() {
    const nav = document.querySelector('.main-nav');
    const toggle = document.querySelector('.mobile-menu-toggle');
    
    if (nav && toggle) {
      const isOpen = nav.classList.toggle('active');
      toggle.setAttribute('aria-expanded', isOpen);
      
      // Empêche le scroll du body quand le menu est ouvert
      document.body.style.overflow = isOpen ? 'hidden' : '';
      
      // Met à jour l'état
      this.state.state.ui.mobileMenuOpen = isOpen;
    }
  }

  /**
   * Gère le redimensionnement de la fenêtre
   */
  handleResize() {
    // Ferme le menu mobile sur desktop
    if (window.innerWidth > 768 && this.state.state.ui.mobileMenuOpen) {
      this.toggleMobileMenu();
    }
    
    // Ajuste les animations selon la taille d'écran
    this.adjustAnimationsForViewport();
  }

  /**
   * Active/désactive l'état de chargement
   */
  setLoading(isLoading) {
    this.state.state.ui.isLoading = isLoading;
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
      overlay.classList.toggle('active', isLoading);
    }
  }

  /**
   * Précharge les ressources non critiques
   */
  async preloadResources() {
    // Précharge les images importantes
    const imagesToPreload = [
      '/assets/hero-bg.webp',
      '/assets/icons/sprite.svg'
    ];
    
    imagesToPreload.forEach(src => {
      const img = new Image();
      img.src = src;
    });
    
    // Précharge les modules secondaires en arrière-plan
    setTimeout(() => {
      this.moduleLoader.preload([
        'script-generator',
        'performance-calculator',
        'export-manager'
      ]);
    }, 2000);
  }

  /**
   * Configure les animations au scroll
   */
  setupScrollAnimations() {
    const observerOptions = {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    };
    
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('animate-in');
          observer.unobserve(entry.target);
        }
      });
    }, observerOptions);
    
    // Observe les éléments avec l'attribut data-animate
    document.querySelectorAll('[data-animate]').forEach(el => {
      observer.observe(el);
    });
  }

  /**
   * Gère les erreurs d'initialisation
   */
  handleInitError(error) {
    // Affiche une interface d'erreur minimale
    const errorHTML = `
      <div class="error-screen">
        <div class="error-content">
          <h1>Oops ! Une erreur est survenue</h1>
          <p>Nous n'avons pas pu charger l'application correctement.</p>
          <p class="error-details">${error.message || 'Erreur inconnue'}</p>
          <button onclick="location.reload()" class="btn btn-primary">
            Recharger la page
          </button>
        </div>
      </div>
    `;
    
    document.body.innerHTML = errorHTML;
  }

  /**
   * Gère les erreurs globales
   */
  handleGlobalError(error) {
    console.error('Erreur globale:', error);
    
    // Ne pas afficher les erreurs de scripts tiers
    if (error.stack && error.stack.includes('chrome-extension://')) {
      return;
    }
    
    // Enregistre l'erreur pour analyse
    this.performanceMonitor.logError(error);
    
    // Affiche une notification discrète
    if (this.notificationManager) {
      this.notificationManager.warning(
        'Une erreur est survenue',
        'L\'application pourrait ne pas fonctionner correctement.'
      );
    }
  }

  /**
   * Actions quand la page devient cachée
   */
  onPageHidden() {
    // Sauvegarde l'état actuel
    this.saveState();
    
    // Pause les animations
    document.body.classList.add('animations-paused');
  }

  /**
   * Actions quand la page redevient visible
   */
  onPageVisible() {
    // Reprend les animations
    document.body.classList.remove('animations-paused');
    
    // Vérifie s'il y a des mises à jour
    this.checkForUpdates();
  }

  /**
   * Gère le retour en ligne
   */
  handleOnline() {
    this.notificationManager.success(
      'Connexion rétablie',
      'Vous êtes de nouveau en ligne.'
    );
    
    // Synchronise les données en attente
    this.syncPendingData();
  }

  /**
   * Gère le passage hors ligne
   */
  handleOffline() {
    this.notificationManager.warning(
      'Mode hors ligne',
      'Certaines fonctionnalités pourraient être limitées.'
    );
  }

  /**
   * Vérifie les mises à jour de l'application
   */
  async checkForUpdates() {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      // Envoie un message au service worker pour vérifier les mises à jour
      navigator.serviceWorker.controller.postMessage({ type: 'CHECK_UPDATES' });
    }
  }

  /**
   * Synchronise les données en attente
   */
  async syncPendingData() {
    // Implémentation future pour synchroniser les configurations
    // sauvegardées en mode hors ligne
    console.log('Synchronisation des données en attente...');
  }

  /**
   * Charge un module de manière dynamique
   */
  async loadModule(moduleName) {
    try {
      return await this.moduleLoader.load(moduleName);
    } catch (error) {
      console.error(`Erreur lors du chargement du module ${moduleName}:`, error);
      this.notificationManager.error(
        'Erreur de chargement',
        `Impossible de charger le module ${moduleName}`
      );
      throw error;
    }
  }

  /**
   * Affiche une section spécifique
   */
  showSection(sectionName) {
    // Cache toutes les sections
    document.querySelectorAll('.app-section').forEach(section => {
      section.classList.remove('active');
    });
    
    // Affiche la section demandée
    const targetSection = document.querySelector(`[data-section="${sectionName}"]`);
    if (targetSection) {
      targetSection.classList.add('active');
    }
  }

  /**
   * Initialise les tooltips
   */
  initTooltips() {
    // Implémentation simple de tooltips
    document.querySelectorAll('[data-tooltip]').forEach(el => {
      el.addEventListener('mouseenter', (e) => {
        const tooltip = document.createElement('div');
        tooltip.className = 'tooltip';
        tooltip.textContent = e.target.dataset.tooltip;
        document.body.appendChild(tooltip);
        
        const rect = e.target.getBoundingClientRect();
        tooltip.style.left = `${rect.left + rect.width / 2}px`;
        tooltip.style.top = `${rect.top - 5}px`;
        
        e.target._tooltip = tooltip;
      });
      
      el.addEventListener('mouseleave', (e) => {
        if (e.target._tooltip) {
          e.target._tooltip.remove();
          delete e.target._tooltip;
        }
      });
    });
  }

  /**
   * Configure l'auto-complétion
   */
  setupAutocomplete() {
    // Sera implémenté avec le module hardware-scanner
    console.log('Auto-complétion configurée');
  }

  /**
   * Ajuste les animations selon le viewport
   */
  adjustAnimationsForViewport() {
    const isMobile = window.innerWidth < 768;
    document.body.classList.toggle('reduced-animations', isMobile);
  }
}

// ===========================================
// Initialisation de l'application
// ===========================================

// Attendre que le DOM soit chargé
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function initApp() {
  // Créé l'instance de l'application
  window.streamConfigApp = new StreamConfigApp();
  
  // Initialise l'application
  window.streamConfigApp.init().catch(error => {
    console.error('Échec de l\'initialisation de l\'application:', error);
  });
}

// Enregistre le Service Worker pour le mode offline
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(registration => {
        console.log('Service Worker enregistré:', registration.scope);
        
        // Écoute les mises à jour
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // Nouvelle version disponible
              window.streamConfigApp?.notificationManager?.info(
                'Mise à jour disponible',
                'Une nouvelle version de l\'application est disponible. Rechargez la page pour l\'obtenir.'
              );
            }
          });
        });
      })
      .catch(error => {
        console.error('Échec de l\'enregistrement du Service Worker:', error);
      });
  });
}

// Export pour les tests
export { StreamConfigApp };

