//  StAuth10222: I Bashshar Toloba, 000892187 certify that this material is my original work.
//  No other person's work has been used without due acknowledgement. I have not
// made my work available to anyone else."

// HOW TO RUN THE APPLICATION:
//   1. Open a terminal in this project folder.
//   2. Install dependencies (only once):
//        npm install express
//        npm install socket.io
//   3. Start the server:
//        node server.js
//   4. Open the following URLs in a web browser:
//        • http://localhost:3000/auctioneer   → Auctioneer page
//        • http://localhost:3000/bidder       → Bidder page
//   5. Use multiple bidder pages to simulate different users.


const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer);

// Serve static files from the "public" folder
app.use(express.static(path.join(__dirname, 'public')));

// Serve the auctioneer page
app.get('/auctioneer', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'auctioneer.html'));
});

// Serve the bidder page
app.get('/bidder', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'bidder.html'));
});

const PORT = process.env.PORT || 3000;

//  Auction variables
let currentAuction = null;      
let auctionTimer = null;        
let auctionEndTimestamp = null; 
let auctioneerSocketId = null;  
const connectedBidders = new Map(); 

//  Function to end the auction
function endCurrentAuction() {
  if (!currentAuction) return;

  io.emit('auction:ended', {
    item: currentAuction.item,
    winner: currentAuction.highestBidder,
    price: currentAuction.highestBid,
    totalBids: currentAuction.totalBids,
    bidders: Object.entries(currentAuction.bidderStats).map(([name, stats]) => ({
      bidder: name,
      highestBid: stats.highest,
      bidCount: stats.count
    })),
    history: currentAuction.history.slice().reverse() // Most recent first
  });

  // Reset the auction state
  currentAuction = null;
  clearTimeout(auctionTimer);
  auctionTimer = null;
}

//  Handle new socket connections
io.on('connection', socket => {
  console.log('Client connected:', socket.id);

  //  When someone joins 
  socket.on('join', userData => {
    if (userData.role === 'auctioneer') {
      auctioneerSocketId = socket.id;
      socket.emit('join:ack', { ok: true, role: 'auctioneer' });

      
      if (currentAuction) {
        socket.emit('auction:resync', currentAuction);
      }

    } else if (userData.role === 'bidder') {
      const bidderName = userData.name?.trim();
      if (!bidderName)
        return socket.emit('join:ack', { ok: false, message: 'Name required' });

      if ([...connectedBidders.values()].includes(bidderName))
        return socket.emit('join:ack', { ok: false, message: 'Name taken' });

      // Add bidder to the list
      connectedBidders.set(socket.id, bidderName);
      socket.emit('join:ack', { ok: true, role: 'bidder', name: bidderName });

      // Send auction information or waiting message
      if (!currentAuction) {
        socket.emit('auction:waiting', { message: 'Waiting for auction to start' });
      } else {
        socket.emit('auction:started', {
          item: currentAuction.item,
          highestBid: currentAuction.highestBid,
          highestBidder: currentAuction.highestBidder,
          timeLeft: Math.max(0, Math.ceil((auctionEndTimestamp - Date.now()) / 1000))
        });
      }
    }
  });

  //  Auction start for thr auctioneer only
  socket.on('auctioneer:start', auctionData => {
    if (socket.id !== auctioneerSocketId) return;
    if (currentAuction) return;

    const { item, startingPrice, time } = auctionData;

    currentAuction = {
      item,
      highestBid: startingPrice,
      highestBidder: 'auctioneer',
      totalBids: 0,
      bidderStats: {}, 
      history: []      
    };

    auctionEndTimestamp = Date.now() + time * 1000;

    io.emit('auction:started', {
      item,
      highestBid: startingPrice,
      highestBidder: 'auctioneer',
      timeLeft: time
    });

    auctionTimer = setTimeout(endCurrentAuction, time * 1000);
  });

  //  Handle bids from the bidders
  socket.on('bid:place', bidData => {
    if (!currentAuction)
      return socket.emit('bid:ack', { ok: false, message: 'No active auction' });

    const bidderName = connectedBidders.get(socket.id);
    if (!bidderName || bidderName !== bidData.name) return;

    const newBid = bidData.bid;
    if (newBid <= currentAuction.highestBid)
      return socket.emit('bid:ack', { ok: false, message: 'Bid too low' });

    // Update auction information
    currentAuction.highestBid = newBid;
    currentAuction.highestBidder = bidderName;
    currentAuction.totalBids += 1;

    if (!currentAuction.bidderStats[bidderName]) {
      currentAuction.bidderStats[bidderName] = { highest: newBid, count: 1 };
    } else {
      currentAuction.bidderStats[bidderName].count += 1;
      if (newBid > currentAuction.bidderStats[bidderName].highest) {
        currentAuction.bidderStats[bidderName].highest = newBid;
      }
    }

    currentAuction.history.push({ bidder: bidderName, bid: newBid });

    socket.emit('bid:ack', { ok: true, message: 'You are the highest bidder!' });

    io.emit('auction:update', {
      item: currentAuction.item,
      highestBid: currentAuction.highestBid,
      highestBidder: currentAuction.highestBidder,
      totalBids: currentAuction.totalBids,
      bidders: Object.entries(currentAuction.bidderStats).map(([name, stats]) => ({
        bidder: name,
        highestBid: stats.highest,
        bidCount: stats.count
      })),
      history: currentAuction.history.slice().reverse(),
      timeLeft: Math.max(0, Math.ceil((auctionEndTimestamp - Date.now()) / 1000))
    });
  });

  //  Handle disconnects from server 
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);

    if (socket.id === auctioneerSocketId) auctioneerSocketId = null;
    connectedBidders.delete(socket.id);
  });
});

//  Start the server
httpServer.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
