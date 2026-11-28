-- AlterTable
ALTER TABLE `checklistitem` ADD COLUMN `aiValidationEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `appliesToType` VARCHAR(20) NOT NULL DEFAULT 'ALL',
    ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `instruction` TEXT NULL,
    ADD COLUMN `isActive` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `isArchived` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `photoCount` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `photoCriteria` TEXT NULL,
    ADD COLUMN `photoRequired` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `requiredAngle` VARCHAR(150) NULL,
    ADD COLUMN `sortOrder` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `vehicleType` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `handover` ADD COLUMN `aiValidationSummary` JSON NULL,
    ADD COLUMN `checklistVersionId` VARCHAR(64) NULL,
    ADD COLUMN `checklistVersionNo` INTEGER NULL,
    ADD COLUMN `inspectionSessionId` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `handoveritem` ADD COLUMN `aiFindingSummary` TEXT NULL,
    ADD COLUMN `aiInspectionFinding` VARCHAR(30) NULL,
    ADD COLUMN `aiValidationStatus` VARCHAR(30) NULL,
    ADD COLUMN `checklistItemVersionId` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `photo` ADD COLUMN `evidenceId` VARCHAR(64) NULL,
    ADD COLUMN `perceptualHash` VARCHAR(64) NULL,
    ADD COLUMN `sha256Hash` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `vehicle` ADD COLUMN `sealNumber` VARCHAR(100) NULL;

-- CreateTable
CREATE TABLE `checklist_category` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `affectsVehicleStatus` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `checklist_category_code_key`(`code`),
    INDEX `checklist_category_isActive_sortOrder_idx`(`isActive`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_template` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(180) NOT NULL,
    `description` TEXT NULL,
    `vehicleType` VARCHAR(100) NULL,
    `appliesToType` VARCHAR(20) NOT NULL DEFAULT 'ALL',
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `activeVersionId` VARCHAR(64) NULL,
    `createdById` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `checklist_template_code_key`(`code`),
    INDEX `checklist_template_isActive_isArchived_idx`(`isActive`, `isArchived`),
    INDEX `checklist_template_vehicleType_appliesToType_idx`(`vehicleType`, `appliesToType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_version` (
    `id` VARCHAR(191) NOT NULL,
    `templateId` VARCHAR(64) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    `title` VARCHAR(200) NULL,
    `notes` TEXT NULL,
    `publishedAt` DATETIME(3) NULL,
    `publishedById` VARCHAR(64) NULL,
    `archivedAt` DATETIME(3) NULL,
    `createdById` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_version_status_publishedAt_idx`(`status`, `publishedAt`),
    UNIQUE INDEX `checklist_version_templateId_versionNumber_key`(`templateId`, `versionNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_item_version` (
    `id` VARCHAR(191) NOT NULL,
    `versionId` VARCHAR(64) NOT NULL,
    `legacyChecklistItemId` VARCHAR(64) NULL,
    `code` VARCHAR(64) NOT NULL,
    `category` VARCHAR(30) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `severity` VARCHAR(20) NOT NULL DEFAULT 'Minor',
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `instruction` TEXT NULL,
    `appliesToType` VARCHAR(20) NOT NULL DEFAULT 'ALL',
    `vehicleType` VARCHAR(100) NULL,
    `itemKind` VARCHAR(30) NOT NULL DEFAULT 'CHECKLIST_ITEM',
    `isRequired` BOOLEAN NOT NULL DEFAULT true,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `aiValidationEnabled` BOOLEAN NOT NULL DEFAULT false,
    `maxRetries` INTEGER NOT NULL DEFAULT 3,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_item_version_versionId_sortOrder_idx`(`versionId`, `sortOrder`),
    INDEX `checklist_item_version_legacyChecklistItemId_idx`(`legacyChecklistItemId`),
    INDEX `checklist_item_version_category_isActive_idx`(`category`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_criterion` (
    `id` VARCHAR(191) NOT NULL,
    `itemVersionId` VARCHAR(64) NOT NULL,
    `name` VARCHAR(180) NOT NULL,
    `description` TEXT NULL,
    `validationType` VARCHAR(30) NOT NULL DEFAULT 'VISUAL',
    `photoInstruction` TEXT NULL,
    `requiredObjects` JSON NULL,
    `requiredVisibleParts` JSON NULL,
    `qualityStandards` JSON NULL,
    `ocrRules` JSON NULL,
    `matchField` VARCHAR(100) NULL,
    `expectedValue` VARCHAR(255) NULL,
    `isRequired` BOOLEAN NOT NULL DEFAULT true,
    `confidenceThreshold` DOUBLE NOT NULL DEFAULT 0.75,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_criterion_itemVersionId_sortOrder_idx`(`itemVersionId`, `sortOrder`),
    INDEX `checklist_criterion_validationType_isActive_idx`(`validationType`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_photo_requirement` (
    `id` VARCHAR(191) NOT NULL,
    `itemVersionId` VARCHAR(64) NOT NULL,
    `label` VARCHAR(150) NOT NULL,
    `requiredAngle` VARCHAR(150) NULL,
    `instruction` TEXT NULL,
    `minPhotos` INTEGER NOT NULL DEFAULT 1,
    `maxPhotos` INTEGER NOT NULL DEFAULT 1,
    `cameraOnly` BOOLEAN NOT NULL DEFAULT true,
    `requireWhenDamagedOnly` BOOLEAN NOT NULL DEFAULT false,
    `isRequired` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_photo_requirement_itemVersionId_sortOrder_idx`(`itemVersionId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inspection_session` (
    `id` VARCHAR(191) NOT NULL,
    `sessionCode` VARCHAR(50) NOT NULL,
    `userId` VARCHAR(64) NOT NULL,
    `vehicleId` VARCHAR(64) NOT NULL,
    `noPolisi` VARCHAR(50) NOT NULL,
    `handoverId` VARCHAR(64) NULL,
    `checklistVersionId` VARCHAR(64) NOT NULL,
    `checklistSnapshot` JSON NOT NULL,
    `processType` VARCHAR(20) NOT NULL DEFAULT 'mulai',
    `scanTokenHash` VARCHAR(128) NULL,
    `idempotencyKey` VARCHAR(128) NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `progressPercent` INTEGER NOT NULL DEFAULT 0,
    `requiredItemsCount` INTEGER NOT NULL DEFAULT 0,
    `completedItemsCount` INTEGER NOT NULL DEFAULT 0,
    `rejectedItemsCount` INTEGER NOT NULL DEFAULT 0,
    `pendingItemsCount` INTEGER NOT NULL DEFAULT 0,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finalizedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `inspection_session_sessionCode_key`(`sessionCode`),
    UNIQUE INDEX `inspection_session_handoverId_key`(`handoverId`),
    UNIQUE INDEX `inspection_session_idempotencyKey_key`(`idempotencyKey`),
    INDEX `inspection_session_userId_status_idx`(`userId`, `status`),
    INDEX `inspection_session_vehicleId_status_idx`(`vehicleId`, `status`),
    INDEX `inspection_session_noPolisi_processType_idx`(`noPolisi`, `processType`),
    INDEX `inspection_session_checklistVersionId_idx`(`checklistVersionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inspection_session_item` (
    `id` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(64) NOT NULL,
    `itemVersionId` VARCHAR(64) NOT NULL,
    `itemCode` VARCHAR(64) NOT NULL,
    `category` VARCHAR(30) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `severity` VARCHAR(20) NULL,
    `isGood` BOOLEAN NULL,
    `notes` TEXT NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `retakeCount` INTEGER NOT NULL DEFAULT 0,
    `findingSummary` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `inspection_session_item_sessionId_status_idx`(`sessionId`, `status`),
    UNIQUE INDEX `inspection_session_item_sessionId_itemVersionId_key`(`sessionId`, `itemVersionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inspection_evidence` (
    `id` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(64) NOT NULL,
    `sessionItemId` VARCHAR(64) NULL,
    `itemVersionId` VARCHAR(64) NOT NULL,
    `photoRequirementId` VARCHAR(64) NULL,
    `handoverId` VARCHAR(64) NULL,
    `photoId` VARCHAR(64) NULL,
    `userId` VARCHAR(64) NOT NULL,
    `vehicleId` VARCHAR(64) NOT NULL,
    `noPolisi` VARCHAR(50) NOT NULL,
    `partName` VARCHAR(150) NOT NULL,
    `angle` VARCHAR(150) NULL,
    `originalFileKey` VARCHAR(255) NOT NULL,
    `previewFileKey` VARCHAR(255) NULL,
    `thumbFileKey` VARCHAR(255) NULL,
    `mimeType` VARCHAR(50) NOT NULL DEFAULT 'image/webp',
    `originalMimeType` VARCHAR(50) NULL,
    `originalSizeBytes` INTEGER NOT NULL,
    `sha256Hash` VARCHAR(64) NOT NULL,
    `perceptualHash` VARCHAR(64) NULL,
    `isDuplicateSuspect` BOOLEAN NOT NULL DEFAULT false,
    `duplicateOfEvidenceId` VARCHAR(64) NULL,
    `captureTimestamp` DATETIME(3) NULL,
    `serverUploadTimestamp` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `gpsLat` DOUBLE NULL,
    `gpsLng` DOUBLE NULL,
    `gpsAddress` TEXT NULL,
    `validationStatus` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `inspectionFinding` VARCHAR(30) NULL,
    `confidence` DOUBLE NULL,
    `rejectionReason` TEXT NULL,
    `retakeInstructions` JSON NULL,
    `damageIndications` JSON NULL,
    `aiProvider` VARCHAR(60) NULL,
    `aiModel` VARCHAR(100) NULL,
    `retryCount` INTEGER NOT NULL DEFAULT 0,
    `supersededByEvidenceId` VARCHAR(64) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `inspection_evidence_sessionId_itemVersionId_isActive_idx`(`sessionId`, `itemVersionId`, `isActive`),
    INDEX `inspection_evidence_handoverId_idx`(`handoverId`),
    INDEX `inspection_evidence_vehicleId_partName_createdAt_idx`(`vehicleId`, `partName`, `createdAt`),
    INDEX `inspection_evidence_validationStatus_inspectionFinding_idx`(`validationStatus`, `inspectionFinding`),
    INDEX `inspection_evidence_sha256Hash_idx`(`sha256Hash`),
    INDEX `inspection_evidence_perceptualHash_idx`(`perceptualHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_validation_result` (
    `id` VARCHAR(191) NOT NULL,
    `evidenceId` VARCHAR(64) NOT NULL,
    `evidenceStatus` VARCHAR(30) NOT NULL,
    `inspectionFinding` VARCHAR(30) NULL,
    `confidence` DOUBLE NULL,
    `imageQuality` JSON NULL,
    `recognizedObjects` JSON NULL,
    `requiredViewStatus` JSON NULL,
    `criteriaChecks` JSON NULL,
    `damageDetections` JSON NULL,
    `rejectionReason` TEXT NULL,
    `retakeInstructions` JSON NULL,
    `rawResponse` JSON NULL,
    `provider` VARCHAR(60) NOT NULL,
    `model` VARCHAR(100) NOT NULL,
    `latencyMs` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ai_validation_result_evidenceId_createdAt_idx`(`evidenceId`, `createdAt`),
    INDEX `ai_validation_result_evidenceStatus_createdAt_idx`(`evidenceStatus`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `validation_attempt` (
    `id` VARCHAR(191) NOT NULL,
    `evidenceId` VARCHAR(64) NOT NULL,
    `attemptNumber` INTEGER NOT NULL,
    `jobId` VARCHAR(120) NULL,
    `queueMode` VARCHAR(20) NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'QUEUED',
    `evidenceStatus` VARCHAR(30) NULL,
    `inspectionFinding` VARCHAR(30) NULL,
    `errorCode` VARCHAR(60) NULL,
    `errorMessage` TEXT NULL,
    `provider` VARCHAR(60) NULL,
    `model` VARCHAR(100) NULL,
    `latencyMs` INTEGER NULL,
    `startedAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `validation_attempt_evidenceId_attemptNumber_idx`(`evidenceId`, `attemptNumber`),
    INDEX `validation_attempt_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `before_after_comparison` (
    `id` VARCHAR(191) NOT NULL,
    `vehicleId` VARCHAR(64) NOT NULL,
    `noPolisi` VARCHAR(50) NOT NULL,
    `partName` VARCHAR(150) NOT NULL,
    `angle` VARCHAR(150) NULL,
    `beforeEvidenceId` VARCHAR(64) NOT NULL,
    `afterEvidenceId` VARCHAR(64) NOT NULL,
    `beforeHandoverId` VARCHAR(64) NULL,
    `afterHandoverId` VARCHAR(64) NULL,
    `comparable` BOOLEAN NOT NULL DEFAULT false,
    `incompatibilityReason` TEXT NULL,
    `changesDetected` BOOLEAN NOT NULL DEFAULT false,
    `changeSummary` TEXT NULL,
    `visualDiffDetails` JSON NULL,
    `confidence` DOUBLE NULL,
    `provider` VARCHAR(60) NULL,
    `model` VARCHAR(100) NULL,
    `createdById` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `before_after_comparison_vehicleId_partName_createdAt_idx`(`vehicleId`, `partName`, `createdAt`),
    INDEX `before_after_comparison_beforeEvidenceId_afterEvidenceId_idx`(`beforeEvidenceId`, `afterEvidenceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `handover_checklistVersionId_idx` ON `handover`(`checklistVersionId`);

-- CreateIndex
CREATE INDEX `handover_inspectionSessionId_idx` ON `handover`(`inspectionSessionId`);

-- CreateIndex
CREATE INDEX `handoveritem_checklistItemVersionId_idx` ON `handoveritem`(`checklistItemVersionId`);

-- CreateIndex
CREATE INDEX `photo_evidenceId_idx` ON `photo`(`evidenceId`);

-- AddForeignKey
ALTER TABLE `handover` ADD CONSTRAINT `handover_checklistVersionId_fkey` FOREIGN KEY (`checklistVersionId`) REFERENCES `checklist_version`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_version` ADD CONSTRAINT `checklist_version_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `checklist_template`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_item_version` ADD CONSTRAINT `checklist_item_version_versionId_fkey` FOREIGN KEY (`versionId`) REFERENCES `checklist_version`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_criterion` ADD CONSTRAINT `checklist_criterion_itemVersionId_fkey` FOREIGN KEY (`itemVersionId`) REFERENCES `checklist_item_version`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_photo_requirement` ADD CONSTRAINT `checklist_photo_requirement_itemVersionId_fkey` FOREIGN KEY (`itemVersionId`) REFERENCES `checklist_item_version`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session` ADD CONSTRAINT `inspection_session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session` ADD CONSTRAINT `inspection_session_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session` ADD CONSTRAINT `inspection_session_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session` ADD CONSTRAINT `inspection_session_checklistVersionId_fkey` FOREIGN KEY (`checklistVersionId`) REFERENCES `checklist_version`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session_item` ADD CONSTRAINT `inspection_session_item_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `inspection_session`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_session_item` ADD CONSTRAINT `inspection_session_item_itemVersionId_fkey` FOREIGN KEY (`itemVersionId`) REFERENCES `checklist_item_version`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `inspection_session`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_sessionItemId_fkey` FOREIGN KEY (`sessionItemId`) REFERENCES `inspection_session_item`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_itemVersionId_fkey` FOREIGN KEY (`itemVersionId`) REFERENCES `checklist_item_version`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_photoRequirementId_fkey` FOREIGN KEY (`photoRequirementId`) REFERENCES `checklist_photo_requirement`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_evidence` ADD CONSTRAINT `inspection_evidence_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_validation_result` ADD CONSTRAINT `ai_validation_result_evidenceId_fkey` FOREIGN KEY (`evidenceId`) REFERENCES `inspection_evidence`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `validation_attempt` ADD CONSTRAINT `validation_attempt_evidenceId_fkey` FOREIGN KEY (`evidenceId`) REFERENCES `inspection_evidence`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `before_after_comparison` ADD CONSTRAINT `before_after_comparison_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `before_after_comparison` ADD CONSTRAINT `before_after_comparison_beforeEvidenceId_fkey` FOREIGN KEY (`beforeEvidenceId`) REFERENCES `inspection_evidence`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `before_after_comparison` ADD CONSTRAINT `before_after_comparison_afterEvidenceId_fkey` FOREIGN KEY (`afterEvidenceId`) REFERENCES `inspection_evidence`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

