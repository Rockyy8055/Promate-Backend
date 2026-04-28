import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface EnhanceTaskRequest {
  raw_text: string
}

interface StructuredTask {
  title: string
  description: string
  category: string
  instructions: string
  urgency: 'low' | 'medium' | 'high'
}

// Fallback response - always safe
const getFallbackTask = (raw_text: string): StructuredTask => ({
  title: raw_text?.slice(0, 100) || 'General Task',
  description: raw_text || 'Task description',
  category: 'other',
  instructions: raw_text || '',
  urgency: 'medium'
})

const SYSTEM_PROMPT = `You are an assistant that converts messy task descriptions into clear, structured task data for a task marketplace app.

Rules:
- Keep it short and clear
- Extract intent properly
- Do not hallucinate unknown data
- If location not mentioned, leave blank
- If urgency unclear, mark as normal

Return JSON only in this format:
{
  "title": "",
  "description": "",
  "category": "",
  "instructions": "",
  "urgency": "low/medium/high"
}

Categories should be one of: delivery, shopping, errand, other
Urgency should be: low, medium, or high

Only return the JSON object, no other text.`

serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  // Store raw_text for fallback
  let raw_text = ''

  try {
    // Parse body safely
    try {
      const body: EnhanceTaskRequest = await req.json()
      raw_text = body?.raw_text || ''
    } catch (parseError) {
      console.error('Failed to parse request body:', parseError)
      return new Response(
        JSON.stringify(getFallbackTask('General Task')),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Enhance task request:', { raw_text: raw_text?.substring(0, 100) })

    // Validate input - return fallback for invalid input
    if (!raw_text || typeof raw_text !== 'string' || raw_text.trim().length < 3) {
      console.warn('Input too short or invalid, returning fallback')
      return new Response(
        JSON.stringify(getFallbackTask(raw_text || 'General Task')),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Truncate if too long
    const truncatedText = raw_text.slice(0, 2000)

    // Get Gemini API key
    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')
    
    if (!GEMINI_API_KEY) {
      console.warn('GEMINI_API_KEY not configured, returning fallback')
      return new Response(
        JSON.stringify(getFallbackTask(truncatedText)),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Call Google Gemini API with error handling
    let structuredTask: StructuredTask
    
    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`
      
      const geminiResponse = await fetch(geminiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: SYSTEM_PROMPT },
                { text: `Convert this into structured task:\n${truncatedText}` }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 500,
            responseMimeType: 'application/json'
          }
        }),
      })

      if (!geminiResponse.ok) {
        console.warn('Gemini API not OK:', geminiResponse.status)
        return new Response(
          JSON.stringify(getFallbackTask(truncatedText)),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const geminiData = await geminiResponse.json()
      console.log('Gemini response received')
      
      const content = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text

      if (!content) {
        console.warn('No content in Gemini response')
        return new Response(
          JSON.stringify(getFallbackTask(truncatedText)),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Parse the structured response safely
      try {
        structuredTask = JSON.parse(content)
      } catch (parseError) {
        console.warn('Failed to parse AI response, using fallback')
        return new Response(
          JSON.stringify(getFallbackTask(truncatedText)),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    } catch (apiError) {
      console.error('Gemini API error:', apiError)
      return new Response(
        JSON.stringify(getFallbackTask(truncatedText)),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Validate and sanitize the structured output
    const validCategories = ['delivery', 'shopping', 'errand', 'other']
    const validUrgencies = ['low', 'medium', 'high']

    const sanitizedTask: StructuredTask = {
      title: String(structuredTask?.title || '').slice(0, 200) || truncatedText.slice(0, 100),
      description: String(structuredTask?.description || '').slice(0, 1000) || truncatedText,
      category: validCategories.includes(structuredTask?.category) ? structuredTask.category : 'other',
      instructions: String(structuredTask?.instructions || '').slice(0, 500) || '',
      urgency: validUrgencies.includes(structuredTask?.urgency) ? structuredTask.urgency : 'medium'
    }

    console.log('Enhanced task:', sanitizedTask)

    // Return the enhanced task - NEVER wrap in success/data
    return new Response(
      JSON.stringify({
        original_text: truncatedText,
        enhanced: sanitizedTask
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    // NEVER return 500 - always return safe fallback
    console.error('Enhance task unhandled error:', error)
    return new Response(
      JSON.stringify(getFallbackTask(raw_text || 'General Task')),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
