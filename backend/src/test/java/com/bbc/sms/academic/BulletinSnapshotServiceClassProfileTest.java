package com.bbc.sms.academic;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class BulletinSnapshotServiceClassProfileTest {

    @Test
    void retainsCompletedPupilsWhenAnotherPupilLeavesSharedPacketAsDraft() {
        assertThat(BulletinSnapshotService.eligibleForClassProfile(new BigDecimal("13.29"),
                List.of("S1:MATH:GRADE_PACKET_DRAFT"))).isTrue();
        assertThat(BulletinSnapshotService.eligibleForClassProfile(new BigDecimal("13.29"),
                List.of("S1:MATH:GRADE_PACKET_SUBMITTED"))).isTrue();
    }

    @Test
    void excludesPupilsWithTheirOwnMissingMarksOrReturnedSheet() {
        assertThat(BulletinSnapshotService.eligibleForClassProfile(new BigDecimal("13.29"),
                List.of("MATH:MISSING", "S1:MATH:GRADE_PACKET_DRAFT"))).isFalse();
        assertThat(BulletinSnapshotService.eligibleForClassProfile(new BigDecimal("13.29"),
                List.of("S1:MATH:GRADE_PACKET_RETURNED"))).isFalse();
        assertThat(BulletinSnapshotService.eligibleForClassProfile(null, List.of())).isFalse();
    }
}
