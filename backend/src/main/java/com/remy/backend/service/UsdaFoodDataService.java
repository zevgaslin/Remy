package com.remy.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.remy.backend.dto.BarcodeProduct;
import java.time.Instant;
import java.util.Comparator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.StreamSupport;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

/** Barcode nutrition comes from USDA Branded Foods, always on a 100-gram basis. */
@Service
public class UsdaFoodDataService {
    private final RestClient client;
    private final String apiKey;
    private record Cached(BarcodeProduct product, Instant expires) {}
    private final ConcurrentHashMap<String,Cached> cache = new ConcurrentHashMap<>();

    public UsdaFoodDataService(@Qualifier("usdaFoodDataClient") RestClient client,
            @Value("${USDA_API_KEY:}") String apiKey) {
        this.client=client; this.apiKey=apiKey.trim();
    }

    public BarcodeProduct lookup(String barcode) {
        if (barcode==null || !barcode.matches("(?:[0-9]{8}|[0-9]{12,14})"))
            throw error(HttpStatus.BAD_REQUEST,"Enter an 8, 12, 13, or 14 digit food barcode.");
        if (apiKey.isBlank()) throw error(HttpStatus.SERVICE_UNAVAILABLE,
                "Barcode lookup is not configured on the server. You can enter the food manually.");
        var cached=cache.get(barcode);
        if (cached!=null && cached.expires().isAfter(Instant.now())) return cached.product();
        try {
            JsonNode hit=search(barcode,barcode);
            // USDA may index a UPC with GTIN padding. Padding is only used for identity,
            // never fuzzy name matching, and the originally scanned digits are preserved.
            if (hit==null && !barcode.equals(gtin(barcode))) hit=search(gtin(barcode),barcode);
            if (hit==null) throw notFound();
            long id=hit.path("fdcId").asLong();
            if (id<=0) throw notFound();
            JsonNode food=client.get().uri("/food/{id}",id).header("X-Api-Key",apiKey)
                    .retrieve().body(JsonNode.class);
            if (food==null || food.path("fdcId").asLong()!=id || !gtin(barcode).equals(gtin(food.path("gtinUpc").asText()))) throw notFound();
            var product=parse(barcode,food);
            if (cache.size()>=256) cache.clear();
            cache.put(barcode,new Cached(product,Instant.now().plusSeconds(86400)));
            return product;
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value()==404) throw notFound();
            if (ex.getStatusCode().value()==429) throw error(HttpStatus.SERVICE_UNAVAILABLE,
                    "USDA's lookup limit was reached. Try again later or enter the food manually.");
            if (ex.getStatusCode().value()==401 || ex.getStatusCode().value()==403)
                throw error(HttpStatus.SERVICE_UNAVAILABLE,"USDA lookup is unavailable. You can enter the food manually.");
            throw unavailable();
        } catch (RestClientException ex) { throw unavailable(); }
    }

    private JsonNode search(String query,String barcode) {
        JsonNode result=client.get().uri(uri->uri.path("/foods/search").queryParam("query",query)
                .queryParam("dataType","Branded").queryParam("pageSize",200).build())
                .header("X-Api-Key",apiKey).retrieve().body(JsonNode.class);
        if (result==null || !result.path("foods").isArray()) return null;
        return StreamSupport.stream(result.path("foods").spliterator(),false)
                .filter(f->gtin(barcode).equals(gtin(f.path("gtinUpc").asText())))
                .max(Comparator.comparing((JsonNode f)->f.path("publishedDate").asText(f.path("publicationDate").asText()))
                        .thenComparingLong(f->f.path("fdcId").asLong()))
                .orElse(null);
    }

    static String gtin(String code) {
        if (code==null || !code.matches("(?:[0-9]{8}|[0-9]{12,14})")) return "";
        return "0".repeat(14-code.length())+code;
    }

    static BarcodeProduct parse(String barcode,JsonNode food) {
        Double calories=nutrient(food,1008,"kcal");
        if (calories==null) {
            Double kj=nutrient(food,1062,"kJ");
            if (kj!=null) calories=kj/4.184;
        }
        String brand=food.path("brandName").asText("");
        if (brand.isBlank()) brand=food.path("brandOwner").asText("");
        String serving=food.path("householdServingFullText").asText("");
        if (serving.isBlank() && food.path("servingSize").isNumber())
            serving=food.get("servingSize").asText()+" "+food.path("servingSizeUnit").asText("");
        return new BarcodeProduct(barcode,food.path("description").asText(""),brand,
                food.path("packageWeight").asText(""),serving,"g",
                new BarcodeProduct.Nutrition(calories,nutrient(food,1003,"g"),nutrient(food,1005,"g"),nutrient(food,1004,"g")),
                "https://fdc.nal.usda.gov/food-details/"+food.path("fdcId").asLong()+"/nutrients");
    }

    private static Double nutrient(JsonNode food,int id,String expectedUnit) {
        // labelNutrients are per serving: do not mix them into this per-100g DTO.
        for (JsonNode row:food.path("foodNutrients")) {
            JsonNode nutrient=row.path("nutrient");
            if (nutrient.path("id").asInt()!=id || !expectedUnit.equalsIgnoreCase(nutrient.path("unitName").asText())) continue;
            JsonNode amount=row.path("amount");
            if (!amount.isNumber()) continue;
            double value=amount.doubleValue();
            if (Double.isFinite(value) && value>=0) return value;
        }
        return null;
    }
    private static ResponseStatusException error(HttpStatus status,String message) { return new ResponseStatusException(status,message); }
    private static ResponseStatusException notFound() { return error(HttpStatus.NOT_FOUND,"This barcode was not found in USDA FoodData Central. You can enter the food manually."); }
    private static ResponseStatusException unavailable() { return error(HttpStatus.BAD_GATEWAY,"USDA FoodData Central could not be reached. Try again or enter the food manually."); }
}
