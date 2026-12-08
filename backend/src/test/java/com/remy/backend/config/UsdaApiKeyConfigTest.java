package com.remy.backend.config;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.mock.env.MockEnvironment;
import static org.assertj.core.api.Assertions.assertThat;

class UsdaApiKeyConfigTest {
    @TempDir Path temporary;
    @Test void loadsPrivatePropertiesFromAFolderWithSpaces() throws Exception {
        Path folder=Files.createDirectory(temporary.resolve("api keys"));
        Path keyFile=folder.resolve("application-secrets.properties");
        Files.writeString(keyFile,"USDA_API_KEY=fixture-key\n");
        var environment=new MockEnvironment()
            .withProperty("spring.config.location","optional:file:"+temporary.resolve("empty.properties"))
            .withProperty("spring.config.import","optional:file:"+keyFile);
        ConfigDataEnvironmentPostProcessor.applyTo(environment);
        assertThat(environment.getProperty("USDA_API_KEY")).isEqualTo("fixture-key");
    }
    @Test void serverConfigurationOverridesTheLocalKeyFile() throws Exception {
        Path folder=Files.createDirectory(temporary.resolve("api keys"));
        Path keyFile=folder.resolve("application-secrets.properties");
        Files.writeString(keyFile,"USDA_API_KEY=local-fixture-key\n");
        var environment=new MockEnvironment()
            .withProperty("spring.config.location","optional:file:"+temporary.resolve("empty.properties"))
            .withProperty("spring.config.import","optional:file:"+keyFile)
            .withProperty("USDA_API_KEY","server-fixture-key");
        ConfigDataEnvironmentPostProcessor.applyTo(environment);
        assertThat(environment.getProperty("USDA_API_KEY")).isEqualTo("server-fixture-key");
    }
}
