import { CATEGORIES, isCategory, type Category } from './categories.ts';

const STORAGE_KEY = 'naksha.category-filters.v2';

type CategoryFilterStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface CategoryFilters {
  /** Returns all currently enabled categories. */
  enabled(): Category[];

  /** Checks whether a category is enabled. */
  isEnabled(category: Category): boolean;

  /** Enables or disables a category. */
  setEnabled(category: Category, enabled: boolean): void;

  /** Reverses the enabled state of a category. */
  toggle(category: Category): void;

  /** Enables all categories and saves the preference. */
  showAll(): void;
}

/**
 * Category visibility preferences, saved in this browser.
 * Filtering continues to work even when localStorage is unavailable.
 */
export function openCategoryFilters(
  storage: () => CategoryFilterStorage = () => localStorage,
): CategoryFilters {
  const allCategories = Object.keys(CATEGORIES) as Category[];

  // Store disabled categories so newly added categories are enabled by default.
  let disabledCategories = new Set<Category>();

  try {
    const saved = storage().getItem(STORAGE_KEY);

    if (saved !== null) {
      const parsed: unknown = JSON.parse(saved);

      if (Array.isArray(parsed)) {
        disabledCategories = new Set(
          parsed.filter((value): value is Category => isCategory(value)),
        );
      }
    }
  } catch {
    // Storage may be blocked or contain invalid data.
    // All categories remain enabled by default.
  }

  function save(): void {
    try {
      storage().setItem(STORAGE_KEY, JSON.stringify([...disabledCategories]));
    } catch {
      // Saving may fail, but filtering must continue to work.
    }
  }

  return {
    enabled() {
      return allCategories.filter(
        (category) => !disabledCategories.has(category),
      );
    },

    isEnabled(category) {
      return !disabledCategories.has(category);
    },

    setEnabled(category, enabled) {
      if (enabled) {
        disabledCategories.delete(category);
      } else {
        disabledCategories.add(category);
      }

      save();
    },

    toggle(category) {
      this.setEnabled(category, !this.isEnabled(category));
    },

    showAll() {
      disabledCategories.clear();
      save();
    },
  };
}
