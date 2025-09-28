// modules/state-manager.js
// Gestionnaire d'état réactif pour l'application
// Utilise les Proxy ES6 pour créer un système réactif sans framework

/**
 * StateManager - Gestionnaire d'état réactif
 * 
 * Cette classe implémente un système d'état réactif qui notifie automatiquement
 * les observateurs lors de changements. Elle utilise les Proxy JavaScript pour
 * intercepter les modifications et déclencher les callbacks appropriés.
 */
export class StateManager {
  constructor(initialState = {}) {
    // Map pour stocker les listeners par chemin
    this.listeners = new Map();
    
    // Historique des états pour le time-travel debugging
    this.history = [];
    this.historyIndex = -1;
    this.maxHistorySize = 50;
    
    // Crée l'état réactif
    this.state = this.createReactiveState(initialState);
    
    // Sauvegarde l'état initial dans l'historique
    this.saveToHistory(initialState);
  }

  /**
   * Crée un objet réactif qui notifie les changements
   * @param {Object} obj - L'objet à rendre réactif
   * @param {Array} path - Le chemin actuel dans l'objet
   * @returns {Proxy} - L'objet wrappé dans un Proxy
   */
  createReactiveState(obj, path = []) {
    // Ne pas proxifier les valeurs primitives
    if (typeof obj !== 'object' || obj === null) {
      return obj;
    }

    // Évite de proxifier plusieurs fois le même objet
    if (obj._isProxy) {
      return obj;
    }

    return new Proxy(obj, {
      get: (target, property) => {
        // Propriété spéciale pour identifier les proxies
        if (property === '_isProxy') {
          return true;
        }

        // Propriété spéciale pour obtenir la valeur brute
        if (property === '_raw') {
          return target;
        }

        const value = target[property];

        // Si c'est un objet, on le rend réactif aussi
        if (typeof value === 'object' && value !== null && !value._isProxy) {
          return this.createReactiveState(value, [...path, property]);
        }

        return value;
      },

      set: (target, property, value) => {
        const oldValue = target[property];
        
        // Évite les mises à jour inutiles
        if (oldValue === value) {
          return true;
        }

        // Met à jour la valeur
        target[property] = value;

        // Construit le chemin complet
        const fullPath = [...path, property].join('.');
        
        // Notifie les listeners
        this.notifyListeners(fullPath, value, oldValue);
        
        // Notifie aussi les listeners des chemins parents
        this.notifyParentListeners(path, target);

        // Sauvegarde dans l'historique
        this.saveToHistory(this.getSnapshot());

        return true;
      },

      deleteProperty: (target, property) => {
        const oldValue = target[property];
        delete target[property];

        const fullPath = [...path, property].join('.');
        this.notifyListeners(fullPath, undefined, oldValue);
        this.notifyParentListeners(path, target);
        this.saveToHistory(this.getSnapshot());

        return true;
      }
    });
  }

  /**
   * S'abonne aux changements d'une propriété spécifique
   * @param {string} path - Le chemin de la propriété (ex: "user.preferences.theme")
   * @param {Function} callback - La fonction à appeler lors d'un changement
   * @returns {Function} - Fonction de désinscription
   */
  subscribe(path, callback) {
    // Normalise le chemin
    const normalizedPath = this.normalizePath(path);
    
    // Crée un Set pour ce chemin s'il n'existe pas
    if (!this.listeners.has(normalizedPath)) {
      this.listeners.set(normalizedPath, new Set());
    }
    
    // Ajoute le callback
    this.listeners.get(normalizedPath).add(callback);

    // Retourne une fonction de désinscription
    return () => {
      const callbacks = this.listeners.get(normalizedPath);
      if (callbacks) {
        callbacks.delete(callback);
        // Supprime le Set s'il est vide
        if (callbacks.size === 0) {
          this.listeners.delete(normalizedPath);
        }
      }
    };
  }

  /**
   * S'abonne à plusieurs chemins en même temps
   * @param {Array<string>} paths - Les chemins à observer
   * @param {Function} callback - La fonction à appeler
   * @returns {Function} - Fonction de désinscription
   */
  subscribeMultiple(paths, callback) {
    const unsubscribers = paths.map(path => this.subscribe(path, callback));
    
    // Retourne une fonction qui désinscrit de tous les chemins
    return () => {
      unsubscribers.forEach(unsubscribe => unsubscribe());
    };
  }

  /**
   * Obtient la valeur à un chemin donné
   * @param {string} path - Le chemin de la propriété
   * @returns {*} - La valeur à ce chemin
   */
  get(path) {
    return this.getValueAtPath(path);
  }

  /**
   * Définit la valeur à un chemin donné
   * @param {string} path - Le chemin de la propriété
   * @param {*} value - La nouvelle valeur
   */
  set(path, value) {
    const parts = path.split('.');
    const lastKey = parts.pop();
    
    // Navigue jusqu'au parent
    let current = this.state;
    for (const part of parts) {
      if (!(part in current)) {
        current[part] = {};
      }
      current = current[part];
    }
    
    // Définit la valeur
    current[lastKey] = value;
  }

  /**
   * Met à jour plusieurs valeurs en une seule opération
   * @param {Object} updates - Objet contenant les chemins et valeurs
   */
  batch(updates) {
    // Désactive temporairement l'historique pour éviter plusieurs entrées
    const originalHistorySize = this.maxHistorySize;
    this.maxHistorySize = 0;
    
    try {
      Object.entries(updates).forEach(([path, value]) => {
        this.set(path, value);
      });
    } finally {
      // Réactive l'historique et sauvegarde une seule entrée
      this.maxHistorySize = originalHistorySize;
      this.saveToHistory(this.getSnapshot());
    }
  }

  /**
   * Notifie les listeners d'un changement
   */
  notifyListeners(path, newValue, oldValue) {
    const callbacks = this.listeners.get(path);
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(newValue, oldValue, path);
        } catch (error) {
          console.error(`Erreur dans le listener pour ${path}:`, error);
        }
      });
    }

    // Notifie aussi les listeners globaux (qui écoutent tout)
    const globalCallbacks = this.listeners.get('*');
    if (globalCallbacks) {
      globalCallbacks.forEach(callback => {
        try {
          callback({ path, newValue, oldValue });
        } catch (error) {
          console.error('Erreur dans le listener global:', error);
        }
      });
    }
  }

  /**
   * Notifie les listeners des chemins parents
   */
  notifyParentListeners(pathArray, currentValue) {
    // Remonte dans l'arborescence
    for (let i = pathArray.length; i > 0; i--) {
      const parentPath = pathArray.slice(0, i).join('.');
      const parentValue = this.getValueAtPath(parentPath);
      
      const callbacks = this.listeners.get(parentPath);
      if (callbacks) {
        callbacks.forEach(callback => {
          try {
            callback(parentValue, undefined, parentPath);
          } catch (error) {
            console.error(`Erreur dans le listener parent pour ${parentPath}:`, error);
          }
        });
      }
    }
  }

  /**
   * Obtient la valeur à un chemin donné
   */
  getValueAtPath(path) {
    if (!path || path === '') return this.state;
    
    const parts = path.split('.');
    let current = this.state;
    
    for (const part of parts) {
      if (current == null) return undefined;
      current = current[part];
    }
    
    return current;
  }

  /**
   * Normalise un chemin pour la cohérence
   */
  normalizePath(path) {
    if (typeof path !== 'string') return '';
    return path.trim().replace(/\s+/g, '');
  }

  /**
   * Crée un snapshot de l'état actuel
   */
  getSnapshot() {
    // Clone profond de l'état sans les proxies
    return this.deepClone(this.state);
  }

  /**
   * Clone profond d'un objet
   */
  deepClone(obj) {
    if (obj === null || typeof obj !== 'object') {
      return obj;
    }

    // Gère les tableaux
    if (Array.isArray(obj)) {
      return obj.map(item => this.deepClone(item));
    }

    // Gère les dates
    if (obj instanceof Date) {
      return new Date(obj);
    }

    // Gère les objets ordinaires
    const cloned = {};
    for (const key in obj) {
      if (obj.hasOwnProperty(key) && key !== '_isProxy' && key !== '_raw') {
        cloned[key] = this.deepClone(obj[key]);
      }
    }

    return cloned;
  }

  /**
   * Sauvegarde l'état actuel dans l'historique
   */
  saveToHistory(state) {
    if (this.maxHistorySize <= 0) return;

    // Supprime les états futurs si on n'est pas à la fin
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }

    // Ajoute le nouvel état
    this.history.push({
      timestamp: Date.now(),
      state: state
    });

    // Limite la taille de l'historique
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    } else {
      this.historyIndex++;
    }
  }

  /**
   * Annule la dernière modification
   */
  undo() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      const { state } = this.history[this.historyIndex];
      this.restoreState(state);
      return true;
    }
    return false;
  }

  /**
   * Rétablit une modification annulée
   */
  redo() {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      const { state } = this.history[this.historyIndex];
      this.restoreState(state);
      return true;
    }
    return false;
  }

  /**
   * Restaure un état depuis l'historique
   */
  restoreState(state) {
    // Désactive temporairement l'historique
    const originalHistorySize = this.maxHistorySize;
    this.maxHistorySize = 0;

    try {
      // Remplace l'état actuel
      Object.keys(this.state).forEach(key => {
        delete this.state[key];
      });
      Object.assign(this.state, this.deepClone(state));
    } finally {
      this.maxHistorySize = originalHistorySize;
    }
  }

  /**
   * Réinitialise l'état à sa valeur initiale
   */
  reset() {
    if (this.history.length > 0) {
      const { state } = this.history[0];
      this.restoreState(state);
      this.history = [this.history[0]];
      this.historyIndex = 0;
    }
  }

  /**
   * Observe les changements avec un sélecteur
   * Utile pour React-like computed values
   */
  watch(selector, callback) {
    let previousValue = selector(this.state);
    
    // S'abonne à tous les changements
    return this.subscribe('*', () => {
      const currentValue = selector(this.state);
      if (currentValue !== previousValue) {
        const oldValue = previousValue;
        previousValue = currentValue;
        callback(currentValue, oldValue);
      }
    });
  }

  /**
   * Crée une propriété calculée
   */
  computed(name, calculator) {
    // Définit un getter sur l'état
    Object.defineProperty(this.state, name, {
      get: () => calculator(this.state),
      enumerable: true,
      configurable: true
    });
  }

  /**
   * Débug : affiche l'état actuel et les listeners
   */
  debug() {
    console.group('🔍 State Manager Debug');
    console.log('État actuel:', this.getSnapshot());
    console.log('Listeners actifs:', Array.from(this.listeners.keys()));
    console.log('Historique:', this.history.length, 'entrées');
    console.log('Position:', this.historyIndex);
    console.groupEnd();
  }
}

// Export pour utilisation dans d'autres modules
export default StateManager;

