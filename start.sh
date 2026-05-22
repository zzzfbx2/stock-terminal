#!/bin/bash
# Stock Terminal — Start both backend and frontend

echo "🚀 Starting Stock Terminal..."

# Start backend
echo "Starting backend on port 8000..."
cd backend
source venv/bin/activate
uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!

# Start frontend
echo "Starting frontend on port 3003..."
cd ../frontend
npm run dev &
FRONTEND_PID=$!

echo ""
echo "=================================="
echo "  Stock Terminal is running!"
echo "  Frontend: http://localhost:3003"
echo "  Backend:  http://localhost:8000"
echo "  API Docs: http://localhost:8000/docs"
echo "=================================="
echo ""
echo "Press Ctrl+C to stop both servers"

# Handle cleanup
trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit" INT TERM
wait
