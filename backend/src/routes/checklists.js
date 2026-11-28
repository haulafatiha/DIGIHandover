const express = require('express');
const router = express.Router();
const prisma = require('../config/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { checklistItemSchema } = require('../validators/schemas');
const { syncLegacyItemToBaselineVersion } = require('../services/checklistVersionService');

// 1. GET All Checklists (mendukung filter activeOnly, category, appliesToType, vehicleType)
router.get('/', async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const items = await prisma.checklistItem.findMany({
      where: includeArchived ? {} : { isArchived: false },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
    });
    res.json(items);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2. POST New Checklist Item (A4: Admin only)
router.post('/', authenticateToken, authorizeRole(['ADMIN', 'SUPER_ADMIN']), async (req, res) => {
  try {
    const { error, value } = checklistItemSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    // Auto-generate sequential ID CHK-xx
    const lastItem = await prisma.checklistItem.findFirst({
      where: { id: { startsWith: 'CHK-' } },
      orderBy: { id: 'desc' }
    });
    let nextNum = 1;
    if (lastItem && lastItem.id) {
      const match = lastItem.id.match(/CHK-(\d+)/);
      if (match) nextNum = parseInt(match[1], 10) + 1;
    }
    const id = `CHK-${String(nextNum).padStart(2, '0')}`;

    const newItem = await prisma.checklistItem.create({
      data: {
        id,
        ...value,
        severity: value.category === 'B' ? '-' : (value.severity || 'Minor')
      }
    });

    await syncLegacyItemToBaselineVersion(newItem, 'UPSERT', req.user?.id);
    res.status(201).json(newItem);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. PUT Update Checklist Item (A4: Admin only)
router.put('/:id', authenticateToken, authorizeRole(['ADMIN', 'SUPER_ADMIN']), async (req, res) => {
  try {
    const { error, value } = checklistItemSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const updated = await prisma.checklistItem.update({
      where: { id: req.params.id },
      data: {
        ...value,
        severity: value.category === 'B' ? '-' : (value.severity || 'Minor')
      }
    });

    await syncLegacyItemToBaselineVersion(updated, 'UPSERT', req.user?.id);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. PATCH Archive / Toggle Active Checklist Item (Admin only)
router.patch('/:id/archive', authenticateToken, authorizeRole(['ADMIN', 'SUPER_ADMIN']), async (req, res) => {
  try {
    const archived = req.body?.isArchived !== undefined ? Boolean(req.body.isArchived) : true;
    const updated = await prisma.checklistItem.update({
      where: { id: req.params.id },
      data: {
        isArchived: archived,
        isActive: archived ? false : true
      }
    });
    await syncLegacyItemToBaselineVersion(updated, 'UPSERT', req.user?.id);
    res.json({ success: true, item: updated });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. DELETE Checklist Item (A4: Admin only)
router.delete('/:id', authenticateToken, authorizeRole(['ADMIN', 'SUPER_ADMIN']), async (req, res) => {
  try {
    const deleted = await prisma.checklistItem.delete({ where: { id: req.params.id } });
    await syncLegacyItemToBaselineVersion(deleted, 'DELETE', req.user?.id);
    res.json({ success: true, message: 'Item checklist berhasil dihapus' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
