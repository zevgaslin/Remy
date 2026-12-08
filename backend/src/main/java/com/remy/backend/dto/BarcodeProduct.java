package com.remy.backend.dto;

/** USDA values are per 100 g as sold; null nutrients mean unknown. */
public record BarcodeProduct(String barcode, String name, String brand, String packageSize,
        String servingSize, String basisUnit, Nutrition nutritionPer100, String sourceUrl) {
    public record Nutrition(Double calories, Double protein, Double carbs, Double fat) {}
}
