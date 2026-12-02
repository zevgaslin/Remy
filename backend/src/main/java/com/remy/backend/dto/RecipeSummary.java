package com.remy.backend.dto;

import com.remy.backend.model.Recipe;
import com.remy.backend.model.RecipeNutrition;

/** Card data only. The full document is available from GET /api/recipes/{id}. */
public record RecipeSummary(Long id, String catalogId, String name, String description,
        String cuisine, String mealType, String difficulty, Integer prepMinutes, Integer cookMinutes,
        Integer servings, RecipeNutrition nutrition, int likes, int dislikes,
        Double ratingAverage, long ratingCount, long usageCount, boolean summary) {
    public static RecipeSummary from(Recipe r) {
        return new RecipeSummary(r.getId(),r.getCatalogId(),r.getName(),r.getDescription(),r.getCuisine(),
            r.getMealType(),r.getDifficulty(),r.getPrepMinutes(),r.getCookMinutes(),r.getServings(),
            r.getNutrition(),r.getLikes(),r.getDislikes(),r.getRatingAverage(),r.getRatingCount(),r.getUsageCount(),true);
    }
}
