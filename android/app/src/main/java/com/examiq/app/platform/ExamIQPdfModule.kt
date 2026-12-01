package com.examiq.app.platform

import android.content.ContentValues
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Native Android OMR PDF generator supporting A4, Short (Letter 8.5x11"), and Long (Folio 8.5x13"):
 * - Centered QR Identity Card matching the mobile preview
 * - Exact item count mirrored from Exam Builder / Answer Key
 * - Answer Sheet Only OR Printable Exam Questionnaire + Answer Sheet
 * - Passing Rate Summary PDF, CSV Grade Sheet, and FileProvider native share/print
 */
class ExamIQPdfModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ExamIQPdf"

  private fun exportsDir(): File =
    File(reactContext.filesDir, "exports").apply { mkdirs() }

  private fun mirrorToDownloads(file: File, mimeType: String): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
    return try {
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, file.name)
        put(MediaStore.Downloads.MIME_TYPE, mimeType)
        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/ExamIQ")
      }
      val uri = reactContext.contentResolver.insert(
        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
        values
      ) ?: return false
      reactContext.contentResolver.openOutputStream(uri)?.use { out ->
        file.inputStream().use { input -> input.copyTo(out) }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun fitSingleLine(text: String, paint: Paint, maxWidth: Float): String {
    val clean = text.replace(Regex("\\s+"), " ").trim()
    if (clean.isEmpty() || paint.measureText(clean) <= maxWidth) return clean
    val ellipsis = "…"
    val ellipsisW = paint.measureText(ellipsis)
    if (ellipsisW >= maxWidth) return ellipsis
    var low = 0
    var high = clean.length
    while (low < high) {
      val mid = (low + high + 1) / 2
      if (paint.measureText(clean, 0, mid) + ellipsisW <= maxWidth) {
        low = mid
      } else {
        high = mid - 1
      }
    }
    return clean.substring(0, low).trimEnd() + ellipsis
  }

  private fun wrapText(
    text: String,
    paint: Paint,
    maxWidth: Float,
    maxLines: Int = Int.MAX_VALUE
  ): List<String> {
    if (maxWidth <= 8f) return listOf(text)
    val lines = mutableListOf<String>()
    val paragraphs = text.replace("\r\n", "\n").split("\n")
    for (paragraph in paragraphs) {
      val trimmedPara = paragraph.trim()
      if (trimmedPara.isEmpty()) {
        if (lines.isNotEmpty() && lines.size < maxLines) lines.add("")
        continue
      }
      val words = trimmedPara.split(Regex("\\s+"))
      var current = StringBuilder()

      fun flushCurrent() {
        if (current.isNotEmpty()) {
          lines.add(current.toString())
          current = StringBuilder()
        }
      }

      for (word in words) {
        if (lines.size >= maxLines) break
        val candidate = if (current.isEmpty()) word else "${current} $word"
        if (paint.measureText(candidate) <= maxWidth) {
          current.setLength(0)
          current.append(candidate)
        } else {
          if (current.isNotEmpty()) {
            flushCurrent()
            if (lines.size >= maxLines) break
          }
          if (paint.measureText(word) <= maxWidth) {
            current.append(word)
          } else {
            // Hard-break ultra-long token (URL, formula, unbroken identifier)
            var idx = 0
            while (idx < word.length && lines.size < maxLines) {
              val count = paint.breakText(word, idx, word.length, true, maxWidth, null)
                .coerceAtLeast(1)
              val chunk = word.substring(idx, (idx + count).coerceAtMost(word.length))
              idx += count
              if (idx < word.length) {
                lines.add(chunk)
              } else {
                current.append(chunk)
              }
            }
          }
        }
      }
      if (current.isNotEmpty()) {
        if (lines.size < maxLines) {
          lines.add(current.toString())
        } else if (lines.isNotEmpty()) {
          val lastIdx = lines.lastIndex
          lines[lastIdx] = fitSingleLine("${lines[lastIdx]} ${current}", paint, maxWidth)
        }
      }
      if (lines.size >= maxLines) break
    }

    if (lines.isEmpty()) return listOf("")
    if (lines.size > maxLines) {
      val trimmed = lines.take(maxLines).toMutableList()
      trimmed[trimmed.lastIndex] = fitSingleLine(trimmed.last(), paint, maxWidth)
      return trimmed
    }
    return lines
  }

  private fun drawOmrPage(
    canvas: Canvas,
    spec: PaperSpec,
    schoolName: String,
    examSubject: String,
    examTerm: String,
    examDate: String,
    studentName: String,
    studentId: String,
    section: String,
    itemCount: Int,
    qrMatrix: JSONArray?,
    qrSize: Int
  ) {
    canvas.drawColor(Color.WHITE)

    val fillBlack = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#111111")
      style = Paint.Style.FILL
    }
    val strokeBlack = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#111111")
      style = Paint.Style.STROKE
      strokeWidth = 1.2f
    }
    val mutedLine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#D4D4CE")
      style = Paint.Style.STROKE
      strokeWidth = 0.8f
    }
    val boldText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#111111")
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val regularText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#4A4A45")
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
    }

    val m = OmrGeometry.MARKER_MARGIN_PT
    val s = OmrGeometry.MARKER_SIZE_PT
    val w = spec.widthPt
    val h = spec.heightPt

    // 1. 4 Solid Black Corner Registration Marks (exact OmrGeometry coordinates)
    canvas.drawRect(m, m, m + s, m + s, fillBlack)
    canvas.drawRect(w - m - s, m, w - m, m + s, fillBlack)
    canvas.drawRect(m, h - m - s, m + s, h - m, fillBlack)
    canvas.drawRect(w - m - s, h - m - s, w - m, h - m, fillBlack)

    // Top registration metadata
    boldText.textSize = 8f
    boldText.textAlign = Paint.Align.CENTER
    boldText.color = Color.parseColor("#6E6E68")
    canvas.drawText(
      "EXAMIQ · OMR TEMPLATE V2 · ${spec.label.uppercase()}",
      w / 2f,
      m + 15f,
      boldText
    )

    // 2. Side-by-Side Header: Left Exam & Student Details (wrapped strictly inside leftMaxWidth) + Right QR Card
    val cardSize = OmrGeometry.QR_CARD_SIZE_PT
    val cardRight = w - OmrGeometry.QR_CARD_RIGHT_INSET_PT
    val cardLeft = cardRight - cardSize
    val cardTop = OmrGeometry.HEADER_TOP_PT
    val cardBottom = cardTop + cardSize
    val leftX = 64f
    val leftMaxWidth = (cardLeft - leftX - 14f).coerceAtLeast(160f)

    boldText.textAlign = Paint.Align.LEFT
    regularText.textAlign = Paint.Align.LEFT

    var headerY = cardTop + 13f
    val cleanSchool = schoolName.trim()
    if (cleanSchool.isNotBlank()) {
      boldText.color = Color.parseColor("#6E6E68")
      boldText.textSize = if (cleanSchool.length > 42) 7.5f else 8.2f
      val schoolLines = wrapText(cleanSchool.uppercase(), boldText, leftMaxWidth, maxLines = 2)
      for (line in schoolLines) {
        canvas.drawText(line, leftX, headerY, boldText)
        headerY += 10.5f
      }
      headerY += 3f
    } else {
      headerY = cardTop + 22f
    }

    val titleRaw = "$examSubject · $examTerm"
    boldText.color = Color.parseColor("#111111")
    boldText.textSize = when {
      titleRaw.length > 46 -> 11.5f
      titleRaw.length > 32 -> 13.5f
      else -> 15f
    }
    val titleLines = wrapText(titleRaw, boldText, leftMaxWidth, maxLines = 2)
    for (line in titleLines) {
      canvas.drawText(line, leftX, headerY, boldText)
      headerY += boldText.textSize + 2.5f
    }

    headerY += 2f
    boldText.textSize = if (studentName.length > 34) 10.5f else 12f
    canvas.drawText(fitSingleLine(studentName, boldText, leftMaxWidth), leftX, headerY, boldText)
    headerY += 14.5f

    regularText.textSize = 9f
    val resolvedDate = if (Regex("\\b20\\d{2}\\b").containsMatchIn(examDate)) {
      examDate
    } else {
      "$examDate, ${java.util.Calendar.getInstance().get(java.util.Calendar.YEAR)}"
    }
    val metaLine1 = "ID: $studentId  ·  $section"
    canvas.drawText(fitSingleLine(metaLine1, regularText, leftMaxWidth), leftX, headerY, regularText)
    headerY += 12.5f
    val metaLine2 = "$resolvedDate  ·  $itemCount items  ·  ${spec.code}"
    canvas.drawText(fitSingleLine(metaLine2, regularText, leftMaxWidth), leftX, headerY, regularText)

    // Right-side clean white QR frame with QR matrix strictly centered horizontally & vertically inside
    val cardRect = RectF(cardLeft, cardTop, cardRight, cardBottom)
    val qrBg = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      style = Paint.Style.FILL
    }
    canvas.drawRoundRect(cardRect, 10f, 10f, qrBg)
    canvas.drawRoundRect(cardRect, 10f, 10f, strokeBlack)

    if (qrMatrix != null && qrSize > 0) {
      val qrBox = 84f
      val qrLeft = cardLeft + (cardSize - qrBox) / 2f
      val qrTop = cardTop + (cardSize - qrBox) / 2f

      val cell = qrBox / qrSize.toFloat()
      for (idx in 0 until qrMatrix.length()) {
        if (qrMatrix.optInt(idx, 0) == 1) {
          val r = idx / qrSize
          val c = idx % qrSize
          canvas.drawRect(
            qrLeft + c * cell,
            qrTop + r * cell,
            qrLeft + (c + 1) * cell + 0.25f,
            qrTop + (r + 1) * cell + 0.25f,
            fillBlack
          )
        }
      }
    }

    // 3. Instructions Strip
    boldText.textAlign = Paint.Align.LEFT
    regularText.textAlign = Paint.Align.LEFT
    regularText.textSize = 9f
    canvas.drawText(
      "Shade bubbles completely with dark pen or pencil.",
      64f,
      196f,
      regularText
    )
    canvas.drawCircle(w - 114f, 193f, 5f, fillBlack)
    boldText.textSize = 9f
    canvas.drawText("Correct", w - 104f, 196f, boldText)
    canvas.drawLine(64f, 204f, w - 64f, 204f, mutedLine)

    // 4. Standardized 2-Column Bubble Grid (exact itemCount mirrored)
    // Bubble guide letters are printed in soft gray (#9A9A92) like Scantron/ZipGrade so
    // unshaded letters are readable to students yet ignored by grayscale OMR shading detection.
    val clampedCount = itemCount.coerceIn(1, 60)
    val choices = arrayOf("A", "B", "C", "D")
    val bubbleOutline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#2A2A27")
      style = Paint.Style.STROKE
      strokeWidth = 1.0f
    }
    val letterPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#9A9A92")
      textSize = 7.4f
      textAlign = Paint.Align.CENTER
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
    }

    val rowsPerCol = OmrGeometry.rowsPerColumn(clampedCount)
    for (itemNum in 1..clampedCount) {
      val zeroIdx = itemNum - 1
      val isRight = zeroIdx >= rowsPerCol
      val rowIdx = if (isRight) zeroIdx - rowsPerCol else zeroIdx

      // Crisp ZipGrade-style row timing tick for row-by-row vertical alignment on folded sheets
      val (tx, ty) = OmrGeometry.timingTickCenterPt(spec, rowIdx, isRight, clampedCount)
      canvas.drawRect(
        tx - OmrGeometry.TIMING_TICK_WIDTH_PT / 2f,
        ty - OmrGeometry.TIMING_TICK_HEIGHT_PT / 2f,
        tx + OmrGeometry.TIMING_TICK_WIDTH_PT / 2f,
        ty + OmrGeometry.TIMING_TICK_HEIGHT_PT / 2f,
        fillBlack
      )

      val (lx, ly) = OmrGeometry.itemRowBaselinePt(spec, itemNum, clampedCount)
      boldText.textSize = 9.5f
      canvas.drawText("$itemNum.", lx, ly + 3.2f, boldText)

      for (cIdx in 0..3) {
        val (cx, cy) = OmrGeometry.bubbleCenterPt(spec, itemNum, cIdx, clampedCount)
        canvas.drawCircle(cx, cy, OmrGeometry.BUBBLE_RADIUS_PT, bubbleOutline)
        canvas.drawText(choices[cIdx], cx, cy + 2.6f, letterPaint)
      }
    }

    // Footer safety line
    canvas.drawLine(64f, h - 72f, w - 64f, h - 72f, mutedLine)
    regularText.textSize = 8.2f
    regularText.textAlign = Paint.Align.CENTER
    canvas.drawText(
      "Do not fold, crease, or cover the 4 corner registration marks or QR card.",
      w / 2f,
      h - 48f,
      regularText
    )
  }

  private fun drawQuestionnairePages(
    doc: PdfDocument,
    spec: PaperSpec,
    startPageNumber: Int,
    schoolName: String,
    examSubject: String,
    examTerm: String,
    section: String,
    examDate: String,
    pointsPerItem: Int,
    questions: JSONArray
  ): Int {
    if (questions.length() == 0) return startPageNumber

    val marginX = 48f
    val contentWidth = spec.widthPt - (marginX * 2f)
    val bottomLimit = spec.heightPt - 58f

    var pageNum = startPageNumber
    val schoolPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#6E6E68")
      textSize = if (schoolName.length > 52) 9f else 10f
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#111111")
      textSize = if ("$examSubject · $examTerm".length > 42) 14.5f else 16.5f
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#6E6E68")
      textSize = 9.8f
    }
    val qPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#111111")
      textSize = 10.8f
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val choicePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#333330")
      textSize = 10.2f
    }
    val footerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#8E8E88")
      textSize = 8.5f
      textAlign = Paint.Align.CENTER
    }
    val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#D6D6D0")
      strokeWidth = 0.8f
    }

    var page = doc.startPage(
      PdfDocument.PageInfo.Builder(spec.widthPt.toInt(), spec.heightPt.toInt(), pageNum).create()
    )
    var canvas = page.canvas
    canvas.drawColor(Color.WHITE)

    fun drawPageFooter(c: Canvas, currentPage: Int) {
      c.drawText(
        fitSingleLine(
          "${examSubject} · ${examTerm} — Page $currentPage",
          footerPaint,
          contentWidth
        ),
        spec.widthPt / 2f,
        spec.heightPt - 28f,
        footerPaint
      )
    }

    fun startNextPage(): Float {
      drawPageFooter(canvas, pageNum)
      doc.finishPage(page)
      pageNum++
      page = doc.startPage(
        PdfDocument.PageInfo.Builder(spec.widthPt.toInt(), spec.heightPt.toInt(), pageNum).create()
      )
      canvas = page.canvas
      canvas.drawColor(Color.WHITE)
      val runningHeader = if (schoolName.isNotBlank()) {
        "$schoolName · $examSubject ($examTerm)"
      } else {
        "$examSubject · $examTerm — Question Sheet"
      }
      canvas.drawText(fitSingleLine(runningHeader, subPaint, contentWidth), marginX, 38f, subPaint)
      canvas.drawLine(marginX, 46f, spec.widthPt - marginX, 46f, linePaint)
      return 66f
    }

    val resolvedQDate = if (Regex("\\b20\\d{2}\\b").containsMatchIn(examDate)) {
      examDate
    } else {
      "$examDate, ${java.util.Calendar.getInstance().get(java.util.Calendar.YEAR)}"
    }

    // Compute accurate total points (MCQ * pointsPerItem + Essay points)
    var totalPoints = 0
    val safePtsPerItem = pointsPerItem.coerceAtLeast(1)
    for (i in 0 until questions.length()) {
      val qObj = questions.getJSONObject(i)
      totalPoints += if (qObj.optString("kind", "mcq") == "essay") {
        qObj.optInt("maxPoints", 10).coerceAtLeast(1)
      } else {
        safePtsPerItem
      }
    }

    // Responsive wrapped page-1 header (school name + exam title + metadata + name/score strip)
    var y = 48f
    if (schoolName.isNotBlank()) {
      val schoolLines = wrapText(schoolName.trim().uppercase(), schoolPaint, contentWidth, maxLines = 3)
      for (line in schoolLines) {
        canvas.drawText(line, marginX, y, schoolPaint)
        y += 13.5f
      }
      y += 4f
    }

    val titleLines = wrapText("$examSubject · $examTerm — Question Sheet", titlePaint, contentWidth, maxLines = 3)
    for (line in titleLines) {
      canvas.drawText(line, marginX, y, titlePaint)
      y += titlePaint.textSize + 4f
    }

    val metaLines = wrapText("$section   ·   $resolvedQDate   ·   ${spec.label}", subPaint, contentWidth, maxLines = 2)
    for (line in metaLines) {
      canvas.drawText(line, marginX, y, subPaint)
      y += 14f
    }

    y += 6f
    val scoreText = "Score: ______ / $totalPoints"
    val scoreWidth = choicePaint.measureText(scoreText)
    canvas.drawText("Name: ____________________________________", marginX, y, choicePaint)
    canvas.drawText(scoreText, spec.widthPt - marginX - scoreWidth, y, choicePaint)
    y += 10f
    canvas.drawLine(marginX, y, spec.widthPt - marginX, y, linePaint)
    y += 22f

    val letters = arrayOf("A", "B", "C", "D")
    val qLineHeight = 14.5f
    val choiceLineHeight = 14f
    val choiceIndent = 14f
    val fullChoiceWidth = contentWidth - choiceIndent
    val colGap = 20f
    val halfChoiceWidth = (fullChoiceWidth - colGap) / 2f

    for (i in 0 until questions.length()) {
      val q = questions.getJSONObject(i)
      val kind = q.optString("kind", "mcq")
      val qNum = q.optInt("num", i + 1)

      if (kind == "essay") {
        val pts = q.optInt("maxPoints", 10)
        val stemLines = wrapText("$qNum. [Essay · $pts pts · Manual] ${q.optString("text")}", qPaint, contentWidth)
        val rubric = q.optString("rubric", "").trim()
        val rubricLines = if (rubric.isNotBlank()) {
          wrapText("Criteria: $rubric", subPaint, contentWidth - 12f)
        } else {
          emptyList()
        }
        val estimatedHeight =
          stemLines.size * qLineHeight +
            (if (rubricLines.isNotEmpty()) rubricLines.size * 13f + 4f else 0f) +
            (4 * 18f) + 20f

        if (y + minOf(estimatedHeight, 130f) > bottomLimit) {
          y = startNextPage()
        }

        for (line in stemLines) {
          if (y > bottomLimit) y = startNextPage()
          canvas.drawText(line, marginX, y, qPaint)
          y += qLineHeight
        }
        if (rubricLines.isNotEmpty()) {
          y += 2f
          for (line in rubricLines) {
            if (y > bottomLimit) y = startNextPage()
            canvas.drawText(line, marginX + 12f, y, subPaint)
            y += 13f
          }
        }
        for (lineIdx in 0..3) {
          if (y + 18f > bottomLimit) y = startNextPage()
          y += 18f
          canvas.drawLine(marginX + 10f, y, spec.widthPt - marginX, y, linePaint)
        }
        y += 18f
        continue
      }

      // Multiple-choice item with full word-wrapping & adaptive 1-col / 2-col choices
      val stemLines = wrapText("$qNum. ${q.optString("text")}", qPaint, contentWidth)
      val choices = q.optJSONArray("choices")
      val choiceStrings = (0 until minOf(4, choices?.length() ?: 0)).map { idx ->
        "${letters[idx]}. ${choices?.optString(idx, "") ?: ""}"
      }
      val useTwoColumns = choiceStrings.size == 4 &&
        choiceStrings.all { choicePaint.measureText(it) <= halfChoiceWidth }

      val estimatedChoiceHeight = if (useTwoColumns) {
        2 * choiceLineHeight + 6f
      } else {
        choiceStrings.sumOf { wrapText(it, choicePaint, fullChoiceWidth).size } * choiceLineHeight + 6f
      }
      val totalBlockHeight = stemLines.size * qLineHeight + 4f + estimatedChoiceHeight + 10f

      // Keep short/medium questions together on one page; paginate line-by-line for giant questions
      if (totalBlockHeight < (bottomLimit - 80f) && y + totalBlockHeight > bottomLimit) {
        y = startNextPage()
      }

      for (line in stemLines) {
        if (y > bottomLimit) y = startNextPage()
        canvas.drawText(line, marginX, y, qPaint)
        y += qLineHeight
      }
      y += 3f

      if (useTwoColumns) {
        val leftColX = marginX + choiceIndent
        val rightColX = leftColX + halfChoiceWidth + colGap
        if (y + choiceLineHeight > bottomLimit) y = startNextPage()
        canvas.drawText(choiceStrings[0], leftColX, y, choicePaint)
        canvas.drawText(choiceStrings[1], rightColX, y, choicePaint)
        y += choiceLineHeight

        if (y + choiceLineHeight > bottomLimit) y = startNextPage()
        canvas.drawText(choiceStrings[2], leftColX, y, choicePaint)
        canvas.drawText(choiceStrings[3], rightColX, y, choicePaint)
        y += choiceLineHeight + 10f
      } else {
        for (choiceStr in choiceStrings) {
          val cLines = wrapText(choiceStr, choicePaint, fullChoiceWidth)
          for (cLine in cLines) {
            if (y > bottomLimit) y = startNextPage()
            canvas.drawText(cLine, marginX + choiceIndent, y, choicePaint)
            y += choiceLineHeight
          }
        }
        y += 10f
      }
    }

    drawPageFooter(canvas, pageNum)
    doc.finishPage(page)
    return pageNum + 1
  }

  @ReactMethod
  fun generateAnswerSheetPdf(sheetJson: String, promise: Promise) {
    val doc = PdfDocument()
    try {
      val obj = JSONObject(sheetJson)
      val spec = PaperSpec.fromCode(obj.optString("paperSize", "A4"))
      val exportMode = obj.optString(
        "exportMode",
        if (obj.optBoolean("includeQuestionnaire", false)) "full-exam" else "sheet-only"
      )
      val schoolName = obj.optString("schoolName", "")
      val pointsPerItem = obj.optInt("pointsPerItem", 1).coerceAtLeast(1)
      val questions = obj.optJSONArray("questions")

      var nextPageNum = 1

      val drawQuestions = exportMode == "questions-only" || exportMode == "full-exam"
      val drawOmr = exportMode == "sheet-only" || exportMode == "full-exam"

      if (drawQuestions && questions != null && questions.length() > 0) {
        nextPageNum = drawQuestionnairePages(
          doc = doc,
          spec = spec,
          startPageNumber = nextPageNum,
          schoolName = schoolName,
          examSubject = obj.optString("subject", "Exam"),
          examTerm = obj.optString("term", "Quiz"),
          section = obj.optString("section", "Grade 10"),
          examDate = obj.optString("date", "Nov 27"),
          pointsPerItem = pointsPerItem,
          questions = questions
        )
      }

      if (drawOmr || nextPageNum == 1) {
        val pageInfo = PdfDocument.PageInfo.Builder(
          spec.widthPt.toInt(),
          spec.heightPt.toInt(),
          nextPageNum
        ).create()
        val page = doc.startPage(pageInfo)
        drawOmrPage(
          canvas = page.canvas,
          spec = spec,
          schoolName = schoolName,
          examSubject = obj.optString("subject", "Exam"),
          examTerm = obj.optString("term", "Quiz"),
          examDate = obj.optString("date", "Nov 27"),
          studentName = obj.optString("studentName", "Student"),
          studentId = obj.optString("studentId", "2026-0001"),
          section = obj.optString("section", "Grade 10"),
          itemCount = obj.optInt("itemCount", 50),
          qrMatrix = obj.optJSONArray("qrMatrix"),
          qrSize = obj.optInt("qrSize", 0)
        )
        doc.finishPage(page)
      }

      val suffix = when (exportMode) {
        "questions-only" -> "Questions"
        "full-exam" -> "FullExam"
        else -> "OMR"
      }
      val safeName = if (exportMode == "questions-only") {
        "${obj.optString("subject")}_${obj.optString("term")}_${spec.code}_$suffix.pdf"
      } else {
        "${obj.optString("subject")}_${obj.optString("studentId")}_${spec.code}_$suffix.pdf"
      }.replace(Regex("[^A-Za-z0-9._-]"), "_")
      val outFile = File(exportsDir(), safeName)
      FileOutputStream(outFile).use { doc.writeTo(it) }

      val inDownloads = mirrorToDownloads(outFile, "application/pdf")
      val result = Arguments.createMap().apply {
        putString("filePath", outFile.absolutePath)
        putString("fileName", safeName)
        putDouble("sizeBytes", outFile.length().toDouble())
        putBoolean("savedToDownloads", inDownloads)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("PDF_SINGLE_ERROR", e.message, e)
    } finally {
      doc.close()
    }
  }

  @ReactMethod
  fun generateBatchAnswerSheetsPdf(batchJson: String, promise: Promise) {
    val doc = PdfDocument()
    try {
      val root = JSONObject(batchJson)
      val spec = PaperSpec.fromCode(root.optString("paperSize", "A4"))
      val sheets = root.getJSONArray("sheets")

      for (i in 0 until sheets.length()) {
        val obj = sheets.getJSONObject(i)
        val pageInfo = PdfDocument.PageInfo.Builder(
          spec.widthPt.toInt(),
          spec.heightPt.toInt(),
          i + 1
        ).create()
        val page = doc.startPage(pageInfo)
        drawOmrPage(
          canvas = page.canvas,
          spec = spec,
          schoolName = obj.optString("schoolName", root.optString("schoolName", "")),
          examSubject = obj.optString("subject", "Exam"),
          examTerm = obj.optString("term", "Quiz"),
          examDate = obj.optString("date", "Nov 27"),
          studentName = obj.optString("studentName", "Student"),
          studentId = obj.optString("studentId", "2026-0001"),
          section = obj.optString("section", "Grade 10"),
          itemCount = obj.optInt("itemCount", 50),
          qrMatrix = obj.optJSONArray("qrMatrix"),
          qrSize = obj.optInt("qrSize", 0)
        )
        doc.finishPage(page)
      }

      val safeName = "${root.optString("subject")}_${root.optString("term")}_${spec.code}_${sheets.length()}.pdf"
        .replace(Regex("[^A-Za-z0-9._-]"), "_")
      val outFile = File(exportsDir(), safeName)
      FileOutputStream(outFile).use { doc.writeTo(it) }

      val inDownloads = mirrorToDownloads(outFile, "application/pdf")
      val result = Arguments.createMap().apply {
        putString("filePath", outFile.absolutePath)
        putString("fileName", safeName)
        putInt("pageCount", sheets.length())
        putDouble("sizeBytes", outFile.length().toDouble())
        putBoolean("savedToDownloads", inDownloads)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("PDF_BATCH_ERROR", e.message, e)
    } finally {
      doc.close()
    }
  }

  @ReactMethod
  fun generatePassingRatePdf(reportJson: String, promise: Promise) {
    val doc = PdfDocument()
    try {
      val root = JSONObject(reportJson)
      val students = root.getJSONArray("students")
      var pageNum = 1
      var page = doc.startPage(PdfDocument.PageInfo.Builder(595, 842, pageNum).create())
      var canvas = page.canvas
      canvas.drawColor(Color.WHITE)

      val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#111111")
        textSize = 20f
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      }
      val headerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#111111")
        textSize = 12f
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      }
      val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#6E6E68")
        textSize = 11f
      }
      val kpiBg = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#F5F5F2")
        style = Paint.Style.FILL
      }
      val rowText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#111111")
        textSize = 11f
      }
      val failText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#D94E28")
        textSize = 11f
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      }
      val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#E4E4DE")
        strokeWidth = 1f
      }

      fun drawTableHeader(c: Canvas, startY: Float): Float {
        c.drawText("Student ID", 44f, startY, headerPaint)
        c.drawText("Name", 136f, startY, headerPaint)
        c.drawText("Section", 308f, startY, headerPaint)
        c.drawText("Score", 442f, startY, headerPaint)
        c.drawText("Status", 498f, startY, headerPaint)
        val lineY = startY + 10f
        c.drawLine(44f, lineY, 551f, lineY, linePaint)
        return lineY + 20f
      }

      canvas.drawText("ExamIQ · Passing Rate Summary", 44f, 60f, titlePaint)
      val reportHeaderLines = wrapText(
        "${root.optString("examTitle")}  ·  ${root.optString("schoolName")}  ·  Teacher: ${root.optString("teacherName")}",
        subPaint,
        507f,
        maxLines = 3
      )
      var headerBottomY = 78f
      for (line in reportHeaderLines) {
        canvas.drawText(line, 44f, headerBottomY, subPaint)
        headerBottomY += 15f
      }

      val kpiTop = headerBottomY + 8f
      val kpiBottom = kpiTop + 66f
      canvas.drawRoundRect(RectF(44f, kpiTop, 290f, kpiBottom), 14f, 14f, kpiBg)
      canvas.drawRoundRect(RectF(306f, kpiTop, 551f, kpiBottom), 14f, 14f, kpiBg)

      canvas.drawText("Passing Rate (>= 75%)", 60f, kpiTop + 22f, subPaint)
      canvas.drawText(
        fitSingleLine(
          "${root.optInt("passingRate")}% (${root.optInt("passedCount")}/${root.optInt("totalStudents")})",
          titlePaint,
          214f
        ),
        60f,
        kpiTop + 50f,
        titlePaint
      )

      canvas.drawText("Class Mean Score", 322f, kpiTop + 22f, subPaint)
      canvas.drawText("${root.optDouble("meanScore")}", 322f, kpiTop + 50f, titlePaint)

      var y = drawTableHeader(canvas, kpiBottom + 36f)

      for (i in 0 until students.length()) {
        if (y > 790f) {
          doc.finishPage(page)
          pageNum += 1
          page = doc.startPage(PdfDocument.PageInfo.Builder(595, 842, pageNum).create())
          canvas = page.canvas
          canvas.drawColor(Color.WHITE)
          canvas.drawText("ExamIQ · Passing Rate Summary (Page $pageNum)", 44f, 52f, subPaint)
          y = drawTableHeader(canvas, 82f)
        }
        val s = students.getJSONObject(i)
        val score = s.optInt("score") + s.optInt("manualScore", 0)
        val total = (s.optInt("total", 50) + s.optInt("manualMax", 0)).coerceAtLeast(1)
        val pct = Math.round((score.toDouble() / total.toDouble()) * 1000.0) / 10.0
        val passed = pct >= 75.0

        canvas.drawText(fitSingleLine(s.optString("id"), rowText, 86f), 44f, y, rowText)
        canvas.drawText(fitSingleLine(s.optString("name"), rowText, 164f), 136f, y, rowText)
        canvas.drawText(fitSingleLine(s.optString("section"), subPaint, 126f), 308f, y, subPaint)
        canvas.drawText("$score / $total", 442f, y, if (passed) rowText else failText)
        canvas.drawText(if (passed) "Passed" else "Below 75%", 498f, y, if (passed) rowText else failText)
        y += 10f
        canvas.drawLine(44f, y, 551f, y, linePaint)
        y += 18f
      }

      doc.finishPage(page)
      val safeName = root.optString("fileName", "ExamIQ_Passing_Summary.pdf")
        .replace(Regex("[^A-Za-z0-9._-]"), "_")
      val outFile = File(exportsDir(), safeName)
      FileOutputStream(outFile).use { doc.writeTo(it) }

      val inDownloads = mirrorToDownloads(outFile, "application/pdf")
      val result = Arguments.createMap().apply {
        putString("filePath", outFile.absolutePath)
        putString("fileName", safeName)
        putDouble("sizeBytes", outFile.length().toDouble())
        putBoolean("savedToDownloads", inDownloads)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("PDF_REPORT_ERROR", e.message, e)
    } finally {
      doc.close()
    }
  }

  @ReactMethod
  fun exportGradeSheetCsv(fileName: String, csvContent: String, promise: Promise) {
    try {
      val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
      val outFile = File(exportsDir(), safeName)
      outFile.writeText(csvContent, Charsets.UTF_8)
      val inDownloads = mirrorToDownloads(outFile, "text/csv")
      val result = Arguments.createMap().apply {
        putString("filePath", outFile.absolutePath)
        putString("fileName", safeName)
        putDouble("sizeBytes", outFile.length().toDouble())
        putBoolean("savedToDownloads", inDownloads)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("CSV_EXPORT_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun shareFile(filePath: String, mimeType: String, title: String, promise: Promise) {
    try {
      val file = File(filePath)
      if (!file.exists()) {
        promise.reject("FILE_NOT_FOUND", "File does not exist: $filePath")
        return
      }
      val authority = "${reactContext.packageName}.fileprovider"
      val uri = FileProvider.getUriForFile(reactContext, authority, file)
      val shareIntent = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, title)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(shareIntent, title).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(chooser)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SHARE_FILE_ERROR", e.message, e)
    }
  }
}
