// modules/router.js
// Système de routage pour Single Page Application
// Gère la navigation sans rechargement de page

/**
 * Router - Gestionnaire de routes pour SPA
 * 
 * Ce module implémente un système de routage côté client qui permet
 * la navigation sans rechargement de page. Il utilise l'History API
 * pour maintenir l'URL synchronisée avec l'état de l'application.
 */
export class Router {
  constructor() {
    // Stockage des routes définies
    this.routes = new Map();
    
    // Route par défaut (404)
    this.notFoundHandler = null;
    
    // Middlewares globaux
    this.middlewares = [];
    
    // État du routeur
    this.currentRoute = null;
    this.previousRoute = null;
    
    // Paramètres de route actuels
    this.params = {};
    this.query = {};
    
    // Historique de navigation
    this.navigationHistory = [];
    this.maxHistorySize = 50;
    
    // Bind des méthodes pour préserver le contexte
    this.handlePopState = this.handlePopState.bind(this);
    this.handleClick = this.handleClick.bind(this);
  }

  /**
   * Initialise le routeur
   */
  init() {
    // Écoute les changements d'URL (boutons précédent/suivant)
    window.addEventListener('popstate', this.handlePopState);
    
    // Intercepte les clics sur les liens
    document.addEventListener('click', this.handleClick);
    
    // Route initiale
    this.navigate(window.location.pathname + window.location.search, { 
      replace: true, 
      skipHistory: true 
    });
  }

  /**
   * Détruit le routeur (nettoyage)
   */
  destroy() {
    window.removeEventListener('popstate', this.handlePopState);
    document.removeEventListener('click', this.handleClick);
  }

  /**
   * Ajoute une route
   * @param {string} path - Le chemin de la route (peut contenir des paramètres)
   * @param {Function} handler - La fonction à exécuter
   * @param {Object} options - Options de la route
   */
  addRoute(path, handler, options = {}) {
    // Convertit le path en regex pour gérer les paramètres
    const { regex, paramNames } = this.pathToRegex(path);
    
    this.routes.set(regex, {
      path,
      handler,
      paramNames,
      options,
      regex
    });
  }

  /**
   * Ajoute plusieurs routes d'un coup
   * @param {Object} routes - Objet contenant les routes
   */
  addRoutes(routes) {
    Object.entries(routes).forEach(([path, handler]) => {
      if (typeof handler === 'function') {
        this.addRoute(path, handler);
      } else if (typeof handler === 'object') {
        this.addRoute(path, handler.handler, handler.options || {});
      }
    });
  }

  /**
   * Définit le gestionnaire pour les routes non trouvées
   * @param {Function} handler - La fonction à exécuter pour les 404
   */
  setNotFound(handler) {
    this.notFoundHandler = handler;
  }

  /**
   * Ajoute un middleware global
   * @param {Function} middleware - Fonction middleware
   */
  use(middleware) {
    this.middlewares.push(middleware);
  }

  /**
   * Navigue vers une URL
   * @param {string} path - Le chemin de destination
   * @param {Object} options - Options de navigation
   */
  async navigate(path, options = {}) {
    // Parse l'URL
    const url = new URL(path, window.location.origin);
    const pathname = url.pathname;
    const search = url.search;
    
    // Trouve la route correspondante
    const route = this.findRoute(pathname);
    
    // Sauvegarde la route précédente
    this.previousRoute = this.currentRoute;
    
    // Exécute les middlewares
    const context = {
      path: pathname,
      query: this.parseQuery(search),
      params: route ? route.params : {},
      route: route ? route.config : null,
      previousRoute: this.previousRoute,
      options
    };
    
    // Exécute les middlewares dans l'ordre
    for (const middleware of this.middlewares) {
      const result = await middleware(context);
      
      // Si un middleware retourne false, on arrête la navigation
      if (result === false) {
        return false;
      }
      
      // Si un middleware retourne une redirection
      if (result && result.redirect) {
        return this.navigate(result.redirect, { replace: true });
      }
    }
    
    // Met à jour l'état
    this.currentRoute = pathname;
    this.params = context.params;
    this.query = context.query;
    
    // Met à jour l'URL si nécessaire
    if (!options.skipHistory) {
      const fullPath = pathname + search;
      if (options.replace) {
        window.history.replaceState({ path: fullPath }, '', fullPath);
      } else {
        window.history.pushState({ path: fullPath }, '', fullPath);
      }
      
      // Ajoute à l'historique interne
      this.addToHistory(fullPath);
    }
    
    // Exécute le handler de la route
    if (route) {
      try {
        await route.config.handler(context);
        
        // Déclenche un événement personnalisé
        this.dispatchRouteChange(pathname, context);
        
      } catch (error) {
        console.error('Erreur dans le handler de route:', error);
        this.handleRouteError(error, context);
      }
    } else {
      // Route non trouvée
      if (this.notFoundHandler) {
        await this.notFoundHandler(context);
      } else {
        console.error('Route non trouvée:', pathname);
      }
    }
    
    // Scroll en haut de la page (sauf si désactivé)
    if (!options.noScroll) {
      window.scrollTo(0, 0);
    }
    
    return true;
  }

  /**
   * Navigue vers la page précédente
   */
  back() {
    window.history.back();
  }

  /**
   * Navigue vers la page suivante
   */
  forward() {
    window.history.forward();
  }

  /**
   * Recharge la route actuelle
   */
  reload() {
    if (this.currentRoute) {
      this.navigate(this.currentRoute, { replace: true });
    }
  }

  /**
   * Convertit un chemin en regex et extrait les noms de paramètres
   * @param {string} path - Le chemin à convertir
   * @returns {Object} - Regex et noms de paramètres
   */
  pathToRegex(path) {
    const paramNames = [];
    
    // Remplace les paramètres :param par des groupes de capture
    const regexStr = path
      .replace(/\//g, '\\/')
      .replace(/:(\w+)/g, (match, paramName) => {
        paramNames.push(paramName);
        return '([^\\/]+)';
      })
      .replace(/\*/g, '(.*)');
    
    return {
      regex: new RegExp(`^${regexStr}$`),
      paramNames
    };
  }

  /**
   * Trouve la route correspondant à un chemin
   * @param {string} path - Le chemin à matcher
   * @returns {Object|null} - La route trouvée ou null
   */
  findRoute(path) {
    for (const [regex, config] of this.routes) {
      const match = path.match(regex);
      
      if (match) {
        // Extrait les paramètres
        const params = {};
        config.paramNames.forEach((name, index) => {
          params[name] = match[index + 1];
        });
        
        return {
          config,
          params,
          match
        };
      }
    }
    
    return null;
  }

  /**
   * Parse la query string
   * @param {string} search - La query string
   * @returns {Object} - Les paramètres parsés
   */
  parseQuery(search) {
    const query = {};
    const searchParams = new URLSearchParams(search);
    
    for (const [key, value] of searchParams) {
      // Gère les paramètres multiples (arrays)
      if (key in query) {
        if (!Array.isArray(query[key])) {
          query[key] = [query[key]];
        }
        query[key].push(value);
      } else {
        query[key] = value;
      }
    }
    
    return query;
  }

  /**
   * Construit une URL avec des paramètres
   * @param {string} path - Le chemin de base
   * @param {Object} params - Les paramètres d'URL
   * @param {Object} query - Les paramètres de query string
   * @returns {string} - L'URL complète
   */
  buildUrl(path, params = {}, query = {}) {
    // Remplace les paramètres dans le chemin
    let url = path;
    Object.entries(params).forEach(([key, value]) => {
      url = url.replace(`:${key}`, value);
    });
    
    // Ajoute la query string
    const searchParams = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach(v => searchParams.append(key, v));
      } else if (value !== null && value !== undefined) {
        searchParams.append(key, value);
      }
    });
    
    const queryString = searchParams.toString();
    return queryString ? `${url}?${queryString}` : url;
  }

  /**
   * Gère le bouton précédent/suivant du navigateur
   * @param {PopStateEvent} event - L'événement popstate
   */
  handlePopState(event) {
    const path = event.state?.path || window.location.pathname;
    this.navigate(path, { skipHistory: true });
  }

  /**
   * Intercepte les clics sur les liens
   * @param {MouseEvent} event - L'événement click
   */
  handleClick(event) {
    // Trouve le lien parent
    const link = event.target.closest('a');
    
    if (!link) return;
    
    // Vérifie si c'est un lien interne
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('http') || 
        href.startsWith('mailto:') || href.startsWith('tel:')) {
      return;
    }
    
    // Vérifie les modificateurs (Ctrl, Cmd, etc.)
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    
    // Vérifie l'attribut target
    if (link.target && link.target !== '_self') {
      return;
    }
    
    // Vérifie l'attribut data-router-ignore
    if (link.hasAttribute('data-router-ignore')) {
      return;
    }
    
    // Empêche la navigation par défaut
    event.preventDefault();
    
    // Navigue avec le routeur
    this.navigate(href);
  }

  /**
   * Ajoute une entrée à l'historique interne
   * @param {string} path - Le chemin à ajouter
   */
  addToHistory(path) {
    this.navigationHistory.push({
      path,
      timestamp: Date.now()
    });
    
    // Limite la taille de l'historique
    if (this.navigationHistory.length > this.maxHistorySize) {
      this.navigationHistory.shift();
    }
  }

  /**
   * Déclenche un événement de changement de route
   * @param {string} path - Le nouveau chemin
   * @param {Object} context - Le contexte de la route
   */
  dispatchRouteChange(path, context) {
    const event = new CustomEvent('routechange', {
      detail: {
        path,
        context,
        previousRoute: this.previousRoute
      }
    });
    
    window.dispatchEvent(event);
  }

  /**
   * Gère les erreurs de route
   * @param {Error} error - L'erreur survenue
   * @param {Object} context - Le contexte de la route
   */
  handleRouteError(error, context) {
    const event = new CustomEvent('routeerror', {
      detail: {
        error,
        context
      }
    });
    
    window.dispatchEvent(event);
    
    // Si aucun listener n'a géré l'erreur, on la relance
    if (!event.defaultPrevented) {
      throw error;
    }
  }

  /**
   * Obtient l'URL actuelle complète
   * @returns {string} - L'URL actuelle
   */
  getCurrentUrl() {
    return window.location.pathname + window.location.search;
  }

  /**
   * Vérifie si une route est active
   * @param {string} path - Le chemin à vérifier
   * @param {boolean} exact - Si true, vérifie l'égalité exacte
   * @returns {boolean} - True si la route est active
   */
  isActive(path, exact = false) {
    const currentPath = this.currentRoute || window.location.pathname;
    
    if (exact) {
      return currentPath === path;
    } else {
      return currentPath.startsWith(path);
    }
  }

  /**
   * Crée un lien avec les classes actives appropriées
   * @param {string} path - Le chemin du lien
   * @param {string} text - Le texte du lien
   * @param {Object} options - Options du lien
   * @returns {string} - Le HTML du lien
   */
  createLink(path, text, options = {}) {
    const isActive = this.isActive(path, options.exact);
    const classes = [options.class || 'router-link'];
    
    if (isActive) {
      classes.push(options.activeClass || 'active');
    }
    
    const attributes = Object.entries(options.attributes || {})
      .map(([key, value]) => `${key}="${value}"`)
      .join(' ');
    
    return `<a href="${path}" class="${classes.join(' ')}" ${attributes}>${text}</a>`;
  }

  /**
   * Débug : affiche l'état du routeur
   */
  debug() {
    console.group('🛣️ Router Debug');
    console.log('Route actuelle:', this.currentRoute);
    console.log('Paramètres:', this.params);
    console.log('Query:', this.query);
    console.log('Routes définies:', Array.from(this.routes.values()).map(r => r.path));
    console.log('Historique:', this.navigationHistory.slice(-5));
    console.groupEnd();
  }
}

// Singleton pour utilisation globale
let routerInstance = null;

/**
 * Obtient l'instance unique du routeur
 * @returns {Router} - L'instance du routeur
 */
export function getRouter() {
  if (!routerInstance) {
    routerInstance = new Router();
  }
  return routerInstance;
}

// Export par défaut
export default Router;

