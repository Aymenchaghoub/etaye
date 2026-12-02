package dev.aymen.etaye.infrastructure.config;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class DataSourceConfigSecretTest {

    private static final String URL = "jdbc:postgresql://localhost:1/none";

    @Test
    void identityDataSourceRefusesAMissingPasswordAndNamesTheProperty() {
        assertThatThrownBy(() -> new DataSourceConfig().identityDataSource(URL, "etaye_identity", "", 5, 1, 2500L))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("ETAYE_IDENTITY_PASSWORD");
    }

    @Test
    void identityDataSourceRefusesABlankPassword() {
        assertThatThrownBy(() -> new DataSourceConfig().identityDataSource(URL, "etaye_identity", "   ", 5, 1, 2500L))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void runtimeDataSourceRefusesAMissingPassword() {
        assertThatThrownBy(() -> new DataSourceConfig().dataSource(URL, "etaye_runtime", "", 10, 2, 2500L, 3, 3))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SPRING_DATASOURCE_PASSWORD");
    }

    @Test
    void theMessageNeverCarriesAValue() {
        assertThatThrownBy(() -> DataSourceConfig.requireSecret(null, "some.property"))
                .hasMessage("The required secret some.property is missing: refusing to start without it");
        assertThatCode(() -> DataSourceConfig.requireSecret("present", "some.property")).doesNotThrowAnyException();
    }
}
