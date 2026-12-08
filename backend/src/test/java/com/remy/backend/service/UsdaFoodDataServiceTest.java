package com.remy.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.*;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class UsdaFoodDataServiceTest {
    private MockRestServiceServer server;
    private RestClient client;
    private UsdaFoodDataService service;
    private final ObjectMapper json=new ObjectMapper();
    @BeforeEach void setup() {
        var builder=RestClient.builder().baseUrl("https://example.test");
        server=MockRestServiceServer.bindTo(builder).build();
        client=builder.build(); service=new UsdaFoodDataService(client,"fixture-key");
    }
    private void search(String query,String foods) {
        server.expect(requestTo(containsString("/foods/search?")))
            .andExpect(queryParam("query",query)).andExpect(queryParam("dataType","Branded"))
            .andExpect(header("X-Api-Key","fixture-key"))
            .andRespond(withSuccess("{\"foods\":"+foods+"}",MediaType.APPLICATION_JSON));
    }
    private void detail(long id,String body) {
        server.expect(requestTo("https://example.test/food/"+id)).andExpect(header("X-Api-Key","fixture-key"))
            .andRespond(withSuccess(body,MediaType.APPLICATION_JSON));
    }
    @Test void verifiesExactGtinReadsPer100GramsAndCaches() {
        search("012345678905","""
          [{"fdcId":10,"gtinUpc":"999999999999"},
           {"fdcId":11,"gtinUpc":"00012345678905","publishedDate":"2025-01-01"},
           {"fdcId":12,"gtinUpc":"0012345678905","publishedDate":"2026-01-01"}]
          """);
        detail(12,"""
          {"fdcId":12,"gtinUpc":"012345678905","description":"Food","brandOwner":"Brand",
           "packageWeight":"500 g","servingSize":30,"servingSizeUnit":"g",
           "labelNutrients":{"calories":{"value":90}},
           "foodNutrients":[{"nutrient":{"id":1008,"unitName":"kcal"},"amount":300},
             {"nutrient":{"id":1003,"unitName":"g"},"amount":12.5},
             {"nutrient":{"id":1005,"unitName":"g"},"amount":0}]}
          """);
        var result=service.lookup("012345678905");
        assertThat(result.barcode()).isEqualTo("012345678905");
        assertThat(result.basisUnit()).isEqualTo("g");
        assertThat(result.packageSize()).isEqualTo("500 g");
        assertThat(result.nutritionPer100().calories()).isEqualTo(300);
        assertThat(result.nutritionPer100().protein()).isEqualTo(12.5);
        assertThat(result.nutritionPer100().carbs()).isZero();
        assertThat(result.nutritionPer100().fat()).isNull();
        assertThat(result.sourceUrl()).isEqualTo("https://fdc.nal.usda.gov/food-details/12/nutrients");
        assertThat(service.lookup("012345678905")).isEqualTo(result);
        server.verify();
    }
    @Test void retriesPaddedSearchButNeverAcceptsFuzzyResults() {
        search("012345678905","[{\"fdcId\":1,\"gtinUpc\":\"999999999999\"}]");
        search("00012345678905","[{\"fdcId\":2,\"gtinUpc\":\"012345678905\"}]");
        detail(2,"{\"fdcId\":2,\"gtinUpc\":\"999999999999\"}");
        assertStatus(()->service.lookup("012345678905"),HttpStatus.NOT_FOUND);
        server.verify();
    }
    @Test void reportsUnknownBarcodeWithoutFetchingUnrelatedFood() {
        search("12345678901234","[{\"fdcId\":1,\"gtinUpc\":\"999999999999\"}]");
        assertStatus(()->service.lookup("12345678901234"),HttpStatus.NOT_FOUND);
        server.verify();
    }
    @Test void usesKilojoulesWithoutInventingLiquidDensityOrMissingMacros() throws Exception {
        var product=UsdaFoodDataService.parse("12345678",json.readTree("""
          {"fdcId":3,"description":"Drink","packageWeight":"1 L","servingSize":240,"servingSizeUnit":"ml",
           "labelNutrients":{"fat":{"value":5}},
           "foodNutrients":[{"nutrient":{"id":1062,"unitName":"kJ"},"amount":418.4},
             {"nutrient":{"id":1003,"unitName":"g"},"amount":-1},
             {"nutrient":{"id":1004,"unitName":"mg"},"amount":2}]}
          """));
        assertThat(product.basisUnit()).isEqualTo("g");
        assertThat(product.servingSize()).isEqualTo("240 ml");
        assertThat(product.nutritionPer100().calories()).isCloseTo(100.0,within(.00001));
        assertThat(product.nutritionPer100().protein()).isNull();
        assertThat(product.nutritionPer100().carbs()).isNull();
        assertThat(product.nutritionPer100().fat()).isNull();
    }
    @Test void validatesBeforeRequestsAndHandlesMissingKey() {
        assertStatus(()->service.lookup("abc"),HttpStatus.BAD_REQUEST);
        assertStatus(()->new UsdaFoodDataService(client,"").lookup("12345678"),HttpStatus.SERVICE_UNAVAILABLE);
        server.verify();
    }
    @Test void translatesUpstreamErrorsWithoutExposingKeyOrErrorBody() {
        for (var status: new HttpStatus[]{HttpStatus.FORBIDDEN,HttpStatus.TOO_MANY_REQUESTS,HttpStatus.INTERNAL_SERVER_ERROR,HttpStatus.NOT_FOUND}) {
            server.reset();
            server.expect(requestTo(containsString("/foods/search?"))).andRespond(withStatus(status).body("fixture-key"));
            assertThatThrownBy(()->service.lookup("12345678")).isInstanceOf(ResponseStatusException.class)
                .hasMessageNotContaining("fixture-key");
            server.verify();
        }
        server.reset();
        server.expect(requestTo(containsString("/foods/search?"))).andRespond(request->{throw new ResourceAccessException("Timeout");});
        assertStatus(()->service.lookup("12345678"),HttpStatus.BAD_GATEWAY);
        server.verify();
    }
    private void assertStatus(Runnable call,HttpStatus status) {
        assertThatThrownBy(call::run).isInstanceOf(ResponseStatusException.class)
            .extracting(ex->((ResponseStatusException)ex).getStatusCode()).isEqualTo(status);
    }
}
